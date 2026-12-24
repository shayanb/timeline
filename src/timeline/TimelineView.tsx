import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minus, Plus, CalendarDays } from 'lucide-react';
import { fitView, MAX_PX_PER_DAY, MIN_PX_PER_DAY } from '../layout/fit';
import { clearMeasureCache } from '../layout/measure';
import { computeLayout, quantize } from '../layout/pack';
import { snapUnit } from '../layout/ticks';
import {
  addMonths, dayToISO, endDay, formatDay, formatDuration, formatRange, precisionOf, startDay, todayDay,
} from '../model/dates';
import { spanOf } from '../model/doc';
import { PRESENT, UNCATEGORIZED, type TimelineEvent } from '../model/types';
import { useStore, visibleEvents } from '../store/store';
import { EventDetails } from '../components/EventPanel';
import { useNarrow } from '../components/ui';
import { BodyLayer, HeaderLayer, headerHeight, type View } from './TimelineSvg';
import type { Theme } from './theme';

type DragMode = 'pan' | 'move' | 'start' | 'end';

interface Gesture {
  mode: DragMode;
  pointerId: number;
  x0: number;
  y0: number;
  start0: number;
  moved: boolean;
  id?: string;
  ev?: TimelineEvent;
  /** What was under the pointer when it went down. The pointer is captured, so later events no longer say. */
  laneHead?: string;
  onToday: boolean;
  /** Recent positions, for the glide after a flick. */
  trail: Array<{ t: number; x: number }>;
}

interface Preview {
  id: string;
  s: number;
  e: number;
  start: string;
  end?: string;
}

const clampZoom = (p: number) => Math.min(Math.max(p, MIN_PX_PER_DAY), MAX_PX_PER_DAY);

export function TimelineView({ theme }: { theme: Theme }) {
  const doc = useStore((s) => s.doc);
  const filters = useStore((s) => s.filters);
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const setWidth = useStore((s) => s.setWidth);
  const fitRequest = useStore((s) => s.fitRequest);
  const focusRequest = useStore((s) => s.focusRequest);
  const selectedId = useStore((s) => s.selectedId);
  const collapsedParents = useStore((s) => s.collapsedParents);

  const wrapRef = useRef<HTMLDivElement>(null);
  const narrow = useNarrow();
  // Starts from the last known width so coming back from another tab draws at once.
  const [width, setLocalWidth] = useState(() => useStore.getState().width);
  const [preview, setPreviewState] = useState<Preview | null>(null);
  const previewRef = useRef<Preview | null>(null);
  const setPreview = (p: Preview | null) => {
    previewRef.current = p;
    setPreviewState(p);
  };
  const [dragging, setDragging] = useState(false);
  const [tip, setTip] = useState<{ id: string; x: number; y: number } | null>(null);
  const [fontTick, setFontTick] = useState(0);
  const gesture = useRef<Gesture | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; pxPerDay: number; anchorDay: number } | null>(null);
  const glide = useRef<number | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const today = todayDay();
  const editing = useStore((s) => !!s.editing);
  const outerRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [pop, setPop] = useState<{ left: number; top: number } | null>(null);

  const events = useMemo(() => visibleEvents(doc, filters), [doc, filters]);

  // Width follows the container.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const apply = () => {
      const w = Math.floor(el.clientWidth);
      if (w > 0) {
        setLocalWidth(w);
        setWidth(w);
      }
    };
    apply();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, [setWidth]);

  // Text widths measured before the web font arrived are off; measure again once it is in.
  useEffect(() => {
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    if (!fonts?.ready) return;
    let alive = true;
    fonts.ready.then(() => {
      if (!alive) return;
      clearMeasureCache();
      setFontTick((n) => n + 1);
    });
    return () => {
      alive = false;
    };
  }, []);

  const fit = useCallback(() => {
    if (!width) return;
    setView(fitView(doc, events, width, today));
  }, [doc, events, width, today, setView]);

  // Fit on first layout, when asked, and when another timeline is opened.
  const fitted = useRef(view ? fitRequest : -1);
  useEffect(() => {
    if (!width) return;
    if (fitted.current !== fitRequest || !viewRef.current) {
      fitted.current = fitRequest;
      fit();
    }
  }, [width, fitRequest, fit]);

  // Centre on a day when asked (from the list, or after saving an event that is off screen).
  const hasView = !!view;
  useEffect(() => {
    const v = viewRef.current;
    if (!focusRequest || !v || !width) return;
    useStore.setState({ focusRequest: null });
    animateTo({ start: focusRequest.day - width / v.pxPerDay / 2, pxPerDay: v.pxPerDay });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest, width, hasView]);

  const q = view ? quantize(view.pxPerDay) : 0;
  const layout = useMemo(
    () => (q ? computeLayout({ doc, events, pxPerDay: q, today, collapsedParents, showEmptyLanes: true }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, events, q, today, collapsedParents, fontTick],
  );

  const stopGlide = () => {
    if (glide.current !== null) cancelAnimationFrame(glide.current);
    glide.current = null;
  };

  function animateTo(target: { start: number; pxPerDay: number }) {
    stopGlide();
    const from = viewRef.current;
    if (!from) return setView(target);
    const t0 = performance.now();
    const dur = 260;
    const step = (now: number) => {
      const t = Math.min((now - t0) / dur, 1);
      const k = 1 - Math.pow(1 - t, 3);
      // Zoom is eased on a log scale so it feels even.
      const p = Math.exp(Math.log(from.pxPerDay) + (Math.log(target.pxPerDay) - Math.log(from.pxPerDay)) * k);
      setView({ start: from.start + (target.start - from.start) * k, pxPerDay: p });
      glide.current = t < 1 ? requestAnimationFrame(step) : null;
    };
    glide.current = requestAnimationFrame(step);
  }

  const zoomBy = useCallback(
    (factor: number, anchorX?: number, animate = false) => {
      const v = viewRef.current;
      if (!v || !width) return;
      const ax = anchorX ?? width / 2;
      const day = v.start + ax / v.pxPerDay;
      const p = clampZoom(v.pxPerDay * factor);
      const next = { start: day - ax / p, pxPerDay: p };
      if (animate) animateTo(next);
      else {
        stopGlide();
        setView(next);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [width, setView],
  );

  const goToday = () => {
    const v = viewRef.current;
    if (v && width) animateTo({ start: today - (width / v.pxPerDay) * 0.62, pxPerDay: v.pxPerDay });
  };

  // Wheel: pinch or ctrl/cmd + wheel zooms, sideways scroll pans, plain vertical scroll is left to the page.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const v = viewRef.current;
      if (!v) return;
      const rect = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        zoomBy(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0045)), e.clientX - rect.left);
      } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) {
        e.preventDefault();
        const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        stopGlide();
        setView({ start: v.start + dx / v.pxPerDay, pxPerDay: v.pxPerDay });
      }
    };
    // Safari on a Mac reports a trackpad pinch as gesture events, not as a wheel.
    let gestureBase = 0;
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      gestureBase = viewRef.current?.pxPerDay ?? 0;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const v = viewRef.current;
      const g = e as Event & { scale?: number; clientX?: number };
      if (!v || !gestureBase || !g.scale) return;
      const rect = el.getBoundingClientRect();
      zoomBy((gestureBase * g.scale) / v.pxPerDay, (g.clientX ?? rect.left + rect.width / 2) - rect.left);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', onGestureStart);
    el.addEventListener('gesturechange', onGestureChange);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', onGestureStart);
      el.removeEventListener('gesturechange', onGestureChange);
    };
  }, [zoomBy, setView]);

  // When the edit form opens beside the timeline, keep the event being edited in view.
  const editingStart = useStore((s) => (s.editing ? s.editing.draft.start : null));
  const editingId = useStore((s) => s.editing?.draft.id ?? null);
  useEffect(() => {
    const v = viewRef.current;
    if (!editingId || !editingStart || !v || !width || narrow) return;
    const day = startDay(editingStart, today);
    if (isNaN(day)) return;
    const x = (day - v.start) * v.pxPerDay;
    if (x < 24 || x > width - 140) animateTo({ start: day - (width * 0.45) / v.pxPerDay, pxPerDay: v.pxPerDay });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId, width]);

  // ---------------------------------------------------------------- pointer gestures

  const localX = (clientX: number) => clientX - (wrapRef.current?.getBoundingClientRect().left ?? 0);

  /** New dates for a drag of `dx` pixels, snapped to days or months depending on zoom. */
  const dragDates = (ev: TimelineEvent, mode: DragMode, dx: number, pxPerDay: number): Preview | null => {
    const unit = snapUnit(pxPerDay);
    let start = ev.start;
    let end = ev.type === 'range' ? ev.end : undefined;
    const ongoing = end === PRESENT;
    const isRange = ev.type === 'range' && !ongoing;
    if (unit === 'month') {
      const n = Math.round(dx / (pxPerDay * 30.4375));
      if (n !== 0) {
        // A year-only date stands for January (a start) or December (an end) once it moves by months.
        const startMonth = precisionOf(start) === 'year' ? `${start}-01` : start;
        if (mode !== 'end') start = addMonths(startMonth, n);
        if (isRange) {
          // "2020" with no end means the whole year: its end has to be written out before either edge moves.
          const wholeYear = !end && precisionOf(ev.start) === 'year';
          const endSource = end ?? ev.start;
          const endMonth = precisionOf(endSource) === 'year' ? `${endSource}-12` : endSource;
          if (mode !== 'start') {
            if (end || mode === 'end' || wholeYear) end = addMonths(endMonth, n);
          } else if (wholeYear) end = endMonth;
        }
      }
    } else {
      const n = Math.round(dx / pxPerDay);
      if (n !== 0) {
        if (mode !== 'end') start = dayToISO(startDay(ev.start) + n);
        if (isRange) {
          const lastDay = endDay(end ?? ev.start);
          if (mode !== 'start') end = dayToISO(lastDay + n);
          else if (!end && precisionOf(ev.start) !== 'day') end = dayToISO(lastDay);
        }
      }
    }
    const s = startDay(start, today);
    const e = ev.type === 'range' ? (ongoing ? Math.max(today, s) : endDay(end ?? start, today)) : s;
    if (e < s) return null; // dragged one edge past the other
    if (ev.type === 'range' && end && !ongoing && end === start && precisionOf(start) === 'day') end = undefined;
    return { id: ev.id, s, e, start, end };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const v = viewRef.current;
    if (!v) return;
    stopGlide();
    setTip(null);
    // A new first finger means any earlier gesture is over, even if its end was never delivered.
    if (e.isPrimary) {
      pointers.current.clear();
      pinch.current = null;
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // Capture on the wrapper, which never leaves the page, so the end of the gesture always arrives here.
    try {
      wrapRef.current?.setPointerCapture(e.pointerId);
    } catch {
      /* the pointer may already be gone */
    }
    if (pointers.current.size === 2) {
      // Second finger down: switch to pinch zoom.
      const [a, b] = [...pointers.current.values()];
      const mid = localX((a.x + b.x) / 2);
      pinch.current = { dist: Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1), pxPerDay: v.pxPerDay, anchorDay: v.start + mid / v.pxPerDay };
      gesture.current = null;
      setPreview(null);
      setDragging(false);
      return;
    }
    const target = e.target as Element;
    const id = target.closest('[data-id]')?.getAttribute('data-id') ?? undefined;
    const handle = target.closest('[data-handle]')?.getAttribute('data-handle') as 'start' | 'end' | undefined;
    const ev = id ? doc.events.find((x) => x.id === id) : undefined;
    let mode: DragMode = 'pan';
    // Only the selected event can be dragged, so panning never moves things by accident.
    if (ev && id === selectedId) mode = handle ?? 'move';
    gesture.current = {
      mode, pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, start0: v.start, moved: false, id, ev,
      laneHead: target.closest('[data-lane-head]')?.getAttribute('data-lane-head') ?? undefined,
      onToday: !!target.closest('[data-today]'),
      trail: [{ t: e.timeStamp, x: e.clientX }],
    };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const v = viewRef.current;
    if (!v) return;
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1);
      const p = clampZoom(pinch.current.pxPerDay * (dist / pinch.current.dist));
      const mid = localX((a.x + b.x) / 2);
      setView({ start: pinch.current.anchorDay - mid / p, pxPerDay: p });
      return;
    }

    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) {
      // Hover card for the mouse.
      if (e.pointerType === 'mouse' && !g) {
        const id = (e.target as Element).closest('[data-id]')?.getAttribute('data-id');
        if (id) setTip({ id, x: localX(e.clientX), y: e.clientY - (wrapRef.current?.getBoundingClientRect().top ?? 0) });
        else if (tip) setTip(null);
      }
      return;
    }
    const dx = e.clientX - g.x0;
    const dy = e.clientY - g.y0;
    if (!g.moved) {
      if (Math.hypot(dx, dy) < 5) return;
      // A mostly vertical touch is the page scrolling; leave it alone.
      if (g.mode === 'pan' && e.pointerType !== 'mouse' && Math.abs(dy) > Math.abs(dx) * 1.2) {
        gesture.current = null;
        return;
      }
      g.moved = true;
      setDragging(true);
    }
    if (g.mode === 'pan') {
      g.trail.push({ t: e.timeStamp, x: e.clientX });
      if (g.trail.length > 6) g.trail.shift();
      setView({ start: g.start0 - dx / v.pxPerDay, pxPerDay: v.pxPerDay });
    } else if (g.ev) {
      const next = dragDates(g.ev, g.mode, dx, v.pxPerDay);
      if (next) setPreview(next);
    }
  };

  const endGesture = (e: React.PointerEvent, cancelled: boolean) => {
    pointers.current.delete(e.pointerId);
    if (pinch.current) {
      if (pointers.current.size < 2) pinch.current = null;
      return;
    }
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gesture.current = null;
    setDragging(false);
    const store = useStore.getState();
    const v = viewRef.current;

    if (g.mode !== 'pan') {
      const p = previewRef.current;
      setPreview(null);
      if (!cancelled && g.moved && p && g.ev && (p.start !== g.ev.start || p.end !== g.ev.end)) {
        store.patchEvent(g.ev.id, { start: p.start, end: p.end }, 'Move event');
        return;
      }
      if (!g.moved && !cancelled && g.id) store.startEdit(g.id); // a second tap on the selected event opens it
      return;
    }

    if (cancelled) return;
    if (g.moved) {
      // Glide on after a flick.
      const a = g.trail[0];
      const b = g.trail[g.trail.length - 1];
      const dt = b.t - a.t;
      let vel = dt > 0 && e.timeStamp - b.t < 80 ? (b.x - a.x) / dt : 0; // px per ms
      if (v && Math.abs(vel) > 0.25) {
        let last = performance.now();
        const step = (now: number) => {
          const cur = viewRef.current;
          if (!cur) return;
          const elapsed = now - last;
          last = now;
          setView({ start: cur.start - (vel * elapsed) / cur.pxPerDay, pxPerDay: cur.pxPerDay });
          vel *= Math.pow(0.994, elapsed);
          glide.current = Math.abs(vel) > 0.03 ? requestAnimationFrame(step) : null;
        };
        glide.current = requestAnimationFrame(step);
      }
      return;
    }

    // A tap or click.
    if (g.laneHead) {
      const cat = doc.categories.find((c) => c.id === g.laneHead);
      if (cat) store.patchCategory(cat.id, { collapsed: !cat.collapsed });
      return;
    }
    if (g.id) {
      store.select(g.id);
      return;
    }
    if (g.onToday) return;
    if (store.selectedId || store.editing) {
      store.select(null);
      store.cancelEdit();
    }
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    const v = viewRef.current;
    const store = useStore.getState();
    // The second click of a double-click on an event has already opened it.
    if (!v || store.editing) return;
    // The pointer was captured by the wrapper, so ask the page what is really under the cursor.
    const target = document.elementFromPoint?.(e.clientX, e.clientY) ?? (e.target as Element);
    if (!wrapRef.current?.contains(target)) return;
    const id = target.closest('[data-id]')?.getAttribute('data-id');
    if (id) {
      store.startEdit(id);
      return;
    }
    if (target.closest('[data-lane-head]') || target.closest('[data-today]')) return;
    // Double-click on empty space: a new event on that day, in that lane.
    const day = Math.floor(v.start + localX(e.clientX) / v.pxPerDay);
    const lane = target.closest('[data-lane]')?.getAttribute('data-lane');
    const unit = snapUnit(v.pxPerDay);
    const iso = dayToISO(day);
    store.startNew({
      start: unit === 'month' ? iso.slice(0, 7) : iso,
      categoryId: lane && lane !== UNCATEGORIZED ? lane : undefined,
    });
  };

  // The details card sits next to the selected event and follows it as the view moves.
  const showPop = !narrow && !editing && !!selectedId && !preview;
  useLayoutEffect(() => {
    if (!showPop) return setPop(null);
    const outer = outerRef.current;
    const el = outer?.querySelector(`[data-id="${CSS.escape(selectedId!)}"]`);
    if (!outer || !el) return setPop(null);
    const o = outer.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const h = popRef.current?.offsetHeight ?? 220;
    const w = 340;
    const left = Math.min(Math.max(Math.max(r.left, o.left) - o.left, 8), Math.max(o.width - w - 8, 8));
    const below = r.bottom + 10 + h <= window.innerHeight || r.top - o.top < h + 60;
    setPop({ left, top: below ? r.bottom - o.top + 10 : r.top - o.top - h - 10 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showPop, selectedId, view?.start, view?.pxPerDay, width, layout, doc]);

  // ---------------------------------------------------------------- render

  const draw: View | null = view && width ? { start: view.start, pxPerDay: view.pxPerDay, width } : null;
  const hh = layout ? headerHeight(layout) : 0;
  const tipEvent = tip ? doc.events.find((x) => x.id === tip.id) : undefined;
  const rangeLabel = draw ? `${formatDay(Math.round(draw.start)).replace(/^\d+ /, '')} – ${formatDay(Math.round(draw.start + width / draw.pxPerDay)).replace(/^\d+ /, '')}` : '';

  const selectedEvent = showPop ? doc.events.find((x) => x.id === selectedId) : undefined;
  return (
    <div className="tl-outer" ref={outerRef}>
    <div className="tl-card">
      <div
        ref={wrapRef}
        className={'tl' + (dragging ? ' is-dragging' : '')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => endGesture(e, false)}
        onPointerCancel={(e) => endGesture(e, true)}
        onPointerLeave={() => setTip(null)}
        onDoubleClick={onDoubleClick}
        role="application"
        aria-label={`Timeline, showing ${rangeLabel}`}
      >
        {draw && layout && (
          <>
            <div className="tl-head">
              <svg width={width} height={hh} role="presentation">
                <HeaderLayer layout={layout} view={draw} theme={theme} today={today} birthDate={doc.birthDate} selectedId={selectedId} />
              </svg>
              {preview && (
                <div className="tl-dragtip" style={{ left: Math.min(Math.max((preview.s - draw.start) * draw.pxPerDay, 8), Math.max(width - 190, 8)) }}>
                  {formatRange(preview.start, preview.end)}
                </div>
              )}
            </div>
            <svg className="tl-body" width={width} height={Math.max(layout.height, 1)} role="presentation">
              <BodyLayer layout={layout} view={draw} theme={theme} today={today} selectedId={selectedId} dragPreview={preview} />
            </svg>
          </>
        )}
      </div>
      <div className="tl-zoom" role="group" aria-label="Zoom">
        <button type="button" onClick={() => zoomBy(1 / 1.6, undefined, true)} aria-label="Zoom out" title="Zoom out (−)"><Minus size={16} /></button>
        <button type="button" onClick={() => zoomBy(1.6, undefined, true)} aria-label="Zoom in" title="Zoom in (+)"><Plus size={16} /></button>
        <span className="tl-zoom-sep" />
        <button type="button" onClick={() => { const f = fitView(doc, events, width, today); animateTo(f); }} aria-label="Fit everything" title="Fit everything (F)"><Maximize2 size={15} /></button>
        <button type="button" onClick={goToday} aria-label="Go to today" title="Go to today (T)"><CalendarDays size={15} /></button>
      </div>
      <TimelineKeys zoomBy={zoomBy} goToday={goToday} fit={() => animateTo(fitView(doc, events, width, today))} pan={(frac) => { const v = viewRef.current; if (v) animateTo({ start: v.start + (width / v.pxPerDay) * frac, pxPerDay: v.pxPerDay }); }} />
    </div>
      {tipEvent && tip && !preview && !dragging && tipEvent.id !== selectedId && <HoverCard ev={tipEvent} x={tip.x} y={tip.y} width={width} today={today} />}
      {selectedEvent && (
        <div ref={popRef} className="tl-pop" style={{ left: pop?.left ?? 0, top: pop?.top ?? 0, visibility: pop ? 'visible' : 'hidden' }}>
          <EventDetails ev={selectedEvent} className="panel panel-pop" />
        </div>
      )}
    </div>
  );
}

function HoverCard({ ev, x, y, width, today }: { ev: TimelineEvent; x: number; y: number; width: number; today: number }) {
  const span = spanOf(ev, today);
  const place = [ev.place?.city, ev.place?.country].filter(Boolean).join(', ');
  const left = Math.min(Math.max(x + 14, 8), Math.max(width - 268, 8));
  return (
    <div className="tl-tip" style={{ left, top: y + 18 }}>
      <strong>{ev.title}</strong>
      <span>
        {formatRange(ev.start, ev.type === 'range' ? ev.end : undefined)}
        {ev.type === 'range' && span.e > span.s ? ` · ${formatDuration(span.e - span.s + 1)}` : ''}
      </span>
      {place && <span>{place}</span>}
      {ev.notes && <span className="tl-tip-notes">{ev.notes.length > 140 ? ev.notes.slice(0, 140) + '…' : ev.notes}</span>}
    </div>
  );
}

/** Keyboard shortcuts that only make sense on the timeline. The app-wide ones live in App. */
function TimelineKeys({ zoomBy, goToday, fit, pan }: { zoomBy: (f: number, x?: number, animate?: boolean) => void; goToday: () => void; fit: () => void; pan: (fraction: number) => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState();
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
      if (typing || e.metaKey || e.ctrlKey || e.altKey || s.dialog || s.editing || s.tab !== 'timeline') return;
      // Enter and the arrows belong to a focused button, link or menu.
      const onControl = !!el?.closest?.('button, a, [role="menu"], [role="radiogroup"]');
      switch (e.key) {
        case '+': case '=': zoomBy(1.6, undefined, true); break;
        case '-': case '_': zoomBy(1 / 1.6, undefined, true); break;
        case 'f': case 'F': case '0': fit(); break;
        case 't': case 'T': goToday(); break;
        case 'ArrowLeft': if (onControl) return; pan(-0.25); break;
        case 'ArrowRight': if (onControl) return; pan(0.25); break;
        case 'Enter': if (onControl || !s.selectedId) return; s.startEdit(s.selectedId); break;
        case 'Delete': case 'Backspace': if (onControl || !s.selectedId) return; s.deleteEvent(s.selectedId); break;
        default: return;
      }
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomBy, goToday, fit, pan]);
  return null;
}
