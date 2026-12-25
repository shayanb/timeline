import type { ReactNode } from 'react';
import { G, TODAY_LABEL, shownTitle, type LaneLayout, type PlacedItem, type TimelineLayout } from '../layout/pack';
import { FONT_STACK, fitText, measureText } from '../layout/measure';
import { computeAxis, type Axis } from '../layout/ticks';
import { ensureContrast, mix, readableOn } from '../model/colors';
import { dayNumber, fromDayNumber, parsePartial, yearsBetween } from '../model/dates';
import type { DateStr } from '../model/types';
import type { Theme } from './theme';

/**
 * The timeline drawing. Pure: the same props always give the same SVG, with every colour
 * written as an attribute, so the on-screen view, the PNG export and the tests share one renderer.
 */
export interface View {
  /** Day number at the left edge (may be fractional). */
  start: number;
  pxPerDay: number;
  width: number;
}

export interface DrawProps {
  layout: TimelineLayout;
  view: View;
  theme: Theme;
  today: number;
  birthDate?: DateStr;
  selectedId?: string | null;
  /** Dates shown for an event while it is being dragged. */
  dragPreview?: { id: string; s: number; e: number } | null;
  /** Off for exports: no resize handles, no hit areas. */
  interactive?: boolean;
}

export const AXIS_H = 46;
const MAJOR_H = 22;

export function headerHeight(layout: TimelineLayout): number {
  const rows = Math.max(layout.lifeRows, 1);
  return AXIS_H + rows * G.lifeRowH + 6;
}

const xOf = (view: View, day: number) => (day - view.start) * view.pxPerDay;

function visibleRange(view: View): { from: number; to: number } {
  return { from: view.start, to: view.start + view.width / view.pxPerDay };
}

// ---------------------------------------------------------------- header

export function HeaderLayer({ layout, view, theme, today, birthDate, selectedId }: DrawProps): ReactNode {
  const { from, to } = visibleRange(view);
  const axis = computeAxis(from - 1, to + 1, view.pxPerDay);
  const h = headerHeight(layout);
  const birth = birthDate && parsePartial(birthDate) ? dayNumber(parsePartial(birthDate)!.y, parsePartial(birthDate)!.m ?? 1, parsePartial(birthDate)!.d ?? 1) : null;
  const out: ReactNode[] = [];

  out.push(<rect key="bg" x={0} y={0} width={view.width} height={h} fill={theme.surface} />);
  out.push(<line key="l1" x1={0} x2={view.width} y1={AXIS_H + 0.5} y2={AXIS_H + 0.5} stroke={theme.line} />);
  out.push(<line key="l2" x1={0} x2={view.width} y1={h - 0.5} y2={h - 0.5} stroke={theme.lineStrong} />);

  // Major row: years (or months when zoomed far in). The label sticks to the left edge while its period is in view.
  for (const t of axis.major) {
    const x0 = xOf(view, t.day);
    const x1 = xOf(view, t.next);
    if (x1 < 0 || x0 > view.width) continue;
    let sub = '';
    if (birth !== null && axis.minorUnit !== 'day' && axis.minorUnit !== 'week' && axis.minorUnit !== 'year') {
      const { y } = fromDayNumber(t.day);
      const age = yearsBetween(birth, dayNumber(y, 12, 31));
      if (age >= 0 && age < 130) sub = `age ${age}`;
    }
    const lw = measureText(t.label, 12, 650);
    const subW = sub ? measureText(sub, 10.5, 500) + 8 : 0;
    const lx = Math.min(Math.max(x0 + 8, 8), x1 - lw - 8);
    if (x0 > 0.5) out.push(<line key={`M${t.day}`} x1={Math.round(x0) + 0.5} x2={Math.round(x0) + 0.5} y1={4} y2={AXIS_H} stroke={theme.lineStrong} />);
    if (x1 - x0 >= lw + 10 && lx >= 4) {
      out.push(
        <text key={`Mt${t.day}`} x={lx} y={16} fontSize={12} fontWeight={650} fill={theme.ink}>{t.label}</text>,
      );
      if (sub && x1 - lx >= lw + subW + 8) {
        out.push(<text key={`Ms${t.day}`} x={lx + lw + 8} y={16} fontSize={10.5} fontWeight={500} fill={theme.ink3}>{sub}</text>);
      }
    }
  }

  // Minor row.
  const centered = axis.minorUnit !== 'day' && axis.minorUnit !== 'week';
  for (const t of axis.minor) {
    const x0 = xOf(view, t.day);
    const x1 = xOf(view, t.next);
    if (x1 < 0 || x0 > view.width) continue;
    const strong = axis.major.length === 0;
    out.push(<line key={`m${t.day}`} x1={Math.round(x0) + 0.5} x2={Math.round(x0) + 0.5} y1={MAJOR_H + 4} y2={AXIS_H} stroke={theme.line} />);
    const lw = measureText(t.label, 10.5, strong ? 600 : 500);
    if (x1 - x0 < lw + 4) continue;
    out.push(
      <text
        key={`mt${t.day}`}
        x={centered ? (x0 + x1) / 2 : x0 + 5}
        y={AXIS_H - 9}
        fontSize={10.5}
        fontWeight={strong ? 600 : 500}
        textAnchor={centered ? 'middle' : 'start'}
        fill={strong ? theme.ink2 : theme.ink3}
      >
        {t.label}
      </text>,
    );
  }

  // Life-event flags and the Today flag share the band under the axis.
  const flags = lifeFlags(layout, view, theme, today);
  for (const f of flags) {
    if (f.x + f.w < -20 || f.x > view.width + 20) continue;
    const y = AXIS_H + 4 + f.row * G.lifeRowH;
    const selected = f.id === selectedId;
    out.push(
      <g key={`f${f.id}`} data-id={f.id === TODAY_ID ? undefined : f.id} data-today={f.id === TODAY_ID ? '' : undefined} className="tl-item tl-flag">
        <line x1={f.x} x2={f.x} y1={y + 2} y2={h} stroke={f.color} strokeWidth={1.5} />
        <rect x={f.x - 0.75} y={y} width={f.w} height={G.lifeRowH - 5} rx={4} fill={f.fill} stroke={selected ? theme.accent : 'none'} strokeWidth={selected ? 2 : 0} />
        <text x={f.x + 7} y={y + 12} fontSize={G.lifeFont} fontWeight={600} fill={f.ink}>{f.text}</text>
      </g>,
    );
  }
  return <g fontFamily={FONT_STACK}>{out}</g>;
}

const TODAY_ID = '__today__';

interface Flag { id: string; x: number; w: number; row: number; color: string; fill: string; ink: string; text: string }

function lifeFlags(layout: TimelineLayout, view: View, theme: Theme, today: number): Flag[] {
  const flags: Flag[] = layout.life.map((m) => {
    const solid = !!m.ev.important;
    const fill = solid ? m.color : mix(m.color, theme.surface, theme.name === 'light' ? 0.84 : 0.74);
    const text = fitText((m.ev.important ? '★ ' : '') + m.ev.title, G.maxOutsideLabel, G.lifeFont, 600);
    return {
      id: m.ev.id,
      x: xOf(view, m.day + 0.5),
      w: measureText(text, G.lifeFont, 600) + 14,
      row: m.row,
      color: m.color,
      fill,
      ink: solid ? readableOn(m.color) : ensureContrast(m.color, fill, 5),
      text,
    };
  });
  const tx = xOf(view, today + 0.5);
  const tw = measureText(TODAY_LABEL, G.lifeFont, 600) + 14;
  flags.push({ id: TODAY_ID, x: tx, w: tw, row: layout.todayRow, color: theme.today, fill: theme.today, ink: readableOn(theme.today), text: TODAY_LABEL });
  return flags;
}

// ---------------------------------------------------------------- body

export function BodyLayer(props: DrawProps): ReactNode {
  const { layout, view, theme, today } = props;
  const { from, to } = visibleRange(view);
  const axis = computeAxis(from - 1, to + 1, view.pxPerDay);
  const height = Math.max(layout.height, 1);
  const out: ReactNode[] = [];

  layout.lanes.forEach((lane, i) => {
    const tint = mix(lane.color, theme.surface, theme.name === 'light' ? 0.965 : 0.945);
    out.push(<rect key={`lb${lane.id}`} data-lane={lane.id} x={0} y={lane.y} width={view.width} height={lane.height} fill={tint} />);
    if (i > 0) out.push(<line key={`ls${lane.id}`} x1={0} x2={view.width} y1={lane.y + 0.5} y2={lane.y + 0.5} stroke={theme.line} />);
  });

  out.push(<Grid key="grid" axis={axis} view={view} theme={theme} height={height} />);

  // Lines for life events and for today run across every lane, behind the events.
  for (const m of layout.life) {
    const x = xOf(view, m.day + 0.5);
    if (x < -2 || x > view.width + 2) continue;
    out.push(<line key={`ll${m.ev.id}`} x1={x} x2={x} y1={0} y2={height} stroke={m.color} strokeWidth={1.5} strokeOpacity={0.6} pointerEvents="none" />);
  }
  const tx = xOf(view, today + 0.5);
  if (tx >= -2 && tx <= view.width + 2) {
    out.push(<line key="today" x1={tx} x2={tx} y1={0} y2={height} stroke={theme.today} strokeWidth={1.5} pointerEvents="none" />);
  }

  for (const lane of layout.lanes) out.push(<Lane key={lane.id} lane={lane} {...props} />);


  // Lane names sit on top of everything, pinned to the left edge.
  for (const lane of layout.lanes) out.push(<LaneHead key={`h${lane.id}`} lane={lane} theme={theme} />);

  return <g fontFamily={FONT_STACK}>{out}</g>;
}

function Grid({ axis, view, theme, height }: { axis: Axis; view: View; theme: Theme; height: number }): ReactNode {
  const lines: ReactNode[] = [];
  const minorGap = axis.minor.length > 1 ? (axis.minor[1].day - axis.minor[0].day) * view.pxPerDay : 100;
  if (minorGap >= 14) {
    for (const t of axis.minor) {
      const x = Math.round(xOf(view, t.day)) + 0.5;
      if (x < 0 || x > view.width) continue;
      lines.push(<line key={`m${t.day}`} x1={x} x2={x} y1={0} y2={height} stroke={theme.line} strokeOpacity={0.75} />);
    }
  }
  for (const t of axis.major) {
    const x = Math.round(xOf(view, t.day)) + 0.5;
    if (x < 0 || x > view.width) continue;
    lines.push(<line key={`M${t.day}`} x1={x} x2={x} y1={0} y2={height} stroke={theme.lineStrong} strokeOpacity={0.8} />);
  }
  return <g pointerEvents="none">{lines}</g>;
}

function LaneHead({ lane, theme }: { lane: LaneLayout; theme: Theme }): ReactNode {
  const name = lane.name.toUpperCase();
  const nameW = measureText(name, 10.5, 650) * 1.07;
  const count = String(lane.count);
  const w = 26 + nameW + 8 + measureText(count, 10.5, 500) + 22;
  const y = lane.y + 5;
  const ink = ensureContrast(lane.color, theme.surface, 4.2);
  return (
    <g data-lane-head={lane.id} className="tl-lanehead" style={{ cursor: 'pointer' }}>
      {/* A taller invisible target, so the pill is easy to tap. */}
      <rect x={0} y={lane.y} width={w + 14} height={G.laneHead + 4} fill="transparent" />
      <rect x={6} y={y} width={w} height={18} rx={9} fill={theme.surface} fillOpacity={0.92} stroke={theme.line} />
      <circle cx={17} cy={y + 9} r={3.5} fill={lane.color} />
      <text x={26} y={y + 12.8} fontSize={10.5} fontWeight={650} letterSpacing="0.05em" fill={ink}>{name}</text>
      <text x={26 + nameW + 8} y={y + 12.8} fontSize={10.5} fontWeight={500} fill={theme.ink3}>{count}</text>
      <path
        d={lane.collapsed ? 'M0 -3 L3.5 0 L0 3' : 'M-3 -1.5 L0 2 L3 -1.5'}
        transform={`translate(${w - 6},${y + 9})`}
        fill="none"
        stroke={theme.ink3}
        strokeWidth={1.4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  );
}

function Lane({ lane, view, theme, selectedId, dragPreview, interactive = true }: DrawProps & { lane: LaneLayout }): ReactNode {
  const top = lane.y + G.laneHead;
  const nodes: ReactNode[] = [];

  if (lane.collapsed) {
    // A folded lane shows its periods as one thin strip.
    for (const it of lane.items) {
      const x1 = xOf(view, it.s);
      const x2 = xOf(view, it.e + 1);
      if (x2 < 0 || x1 > view.width) continue;
      nodes.push(
        it.kind === 'bar' ? (
          <rect key={it.ev.id} x={x1} y={top + 2} width={Math.max(x2 - x1, 2)} height={6} rx={3} fill={it.color} fillOpacity={0.55} />
        ) : (
          <circle key={it.ev.id} cx={xOf(view, it.s + 0.5)} cy={top + 5} r={2.5} fill={it.color} />
        ),
      );
    }
    return <g>{nodes}</g>;
  }

  // Soft backdrops that tie a parent to the rows of its children.
  for (const it of lane.items) {
    if (it.kind !== 'bar' || !it.childCount) continue;
    const kids = lane.items.filter((k) => k.ev.parentId === it.ev.id);
    if (!kids.length) continue;
    const maxRow = Math.max(...lane.items.filter((k) => isDescendant(lane.items, k, it)).map((k) => k.row));
    const x1 = xOf(view, it.s);
    const x2 = xOf(view, it.e + 1);
    if (x2 < 0 || x1 > view.width) continue;
    const y = top + it.row * G.rowH + 1;
    nodes.push(
      <rect
        key={`grp${it.ev.id}`}
        x={x1}
        y={y}
        width={Math.max(x2 - x1, G.minBar)}
        height={(maxRow - it.row + 1) * G.rowH - 2}
        rx={8}
        fill={mix(it.color, theme.surface, theme.name === 'light' ? 0.9 : 0.86)}
        pointerEvents="none"
      />,
    );
  }

  for (const it of lane.items) {
    const preview = dragPreview && dragPreview.id === it.ev.id ? dragPreview : null;
    const s = preview ? preview.s : it.s;
    const e = preview ? preview.e : it.e;
    const selected = it.ev.id === selectedId;
    const y = top + it.row * G.rowH + (G.rowH - G.barH) / 2;
    if (it.kind === 'bar') {
      const x1 = xOf(view, s);
      const x2raw = xOf(view, e + 1);
      const x2 = Math.max(x2raw - 1.5, x1 + G.minBar);
      const labelRoom = it.label === 'right' ? Math.min(it.labelW, G.maxOutsideLabel) + G.labelGap : 0;
      if (x2 + labelRoom < -10 || x1 > view.width + 10) continue;
      nodes.push(<Bar key={it.ev.id} it={it} x1={x1} x2={x2} y={y} view={view} theme={theme} selected={selected} interactive={interactive} />);
    } else {
      const cx = xOf(view, s + 0.5);
      if (cx + G.pointR + G.labelGap + Math.min(it.labelW, G.maxOutsideLabel) < -10 || cx - G.pointR > view.width + 10) continue;
      nodes.push(<Point key={it.ev.id} it={it} cx={cx} y={y} theme={theme} selected={selected} />);
    }
  }
  return <g>{nodes}</g>;
}

function isDescendant(items: PlacedItem[], item: PlacedItem, ancestor: PlacedItem): boolean {
  let cur: PlacedItem | undefined = item;
  for (let i = 0; cur && i < 20; i++) {
    if (cur.ev.id === ancestor.ev.id) return true;
    const pid: string | undefined = cur.ev.parentId;
    cur = pid ? items.find((k) => k.ev.id === pid) : undefined;
  }
  return false;
}

/** A thin outline in the background colour, so a label stays readable where a line runs behind it. */
const halo = (theme: Theme) => ({ stroke: theme.surface, strokeWidth: 3, strokeOpacity: 0.85, strokeLinejoin: 'round' as const, paintOrder: 'stroke' as const });

interface BarProps { it: PlacedItem; x1: number; x2: number; y: number; view: View; theme: Theme; selected: boolean; interactive: boolean }

function Bar({ it, x1, x2, y, view, theme, selected, interactive }: BarProps): ReactNode {
  const { ev, color } = it;
  const light = theme.name === 'light';
  const isParent = it.childCount > 0;
  const w = x2 - x1;
  const solid = !!ev.important;
  // A sliver of a bar would vanish as a tint, so short ones are drawn in full colour.
  const full = solid || w < 14;
  const fill = full ? color : mix(color, theme.surface, isParent ? (light ? 0.66 : 0.56) : light ? 0.8 : 0.66);
  const ink = solid ? readableOn(color) : ensureContrast(mix(color, theme.ink, 0.45), fill, 5.2);
  const h = G.barH;
  const r = Math.min(6, w / 2);
  const weight = solid || isParent ? 600 : 500;
  const title = shownTitle(ev, it.folded ? it.childCount : 0);

  // An ongoing period ends in a point instead of a rounded corner.
  const tip = it.ongoing ? Math.min(8, w / 2) : 0;
  const shape = it.ongoing
    ? `M${x1 + r},${y} H${x2 - tip} L${x2},${y + h / 2} L${x2 - tip},${y + h} H${x1 + r} A${r},${r} 0 0 1 ${x1},${y + h - r} V${y + r} A${r},${r} 0 0 1 ${x1 + r},${y} Z`
    : null;

  let label: ReactNode = null;
  if (it.label === 'inside') {
    // Keep the title in view while any part of the bar is on screen.
    const tx = Math.max(x1, 0) + G.insidePad + (x1 < 0 ? 2 : 0);
    const star = solid ? 15 : 0;
    const room = Math.min(x2, view.width + 40) - tip - G.insidePad - tx - star;
    const text = fitText(title, room, G.font, weight);
    if (text) {
      const tw = measureText(text, G.font, weight);
      label = (
        <>
          <text x={tx} y={y + h / 2 + 4.2} fontSize={G.font} fontWeight={weight} fill={ink}>{text}</text>
          {solid && <Star x={tx + tw + 5} y={y + h / 2} fill={ink} />}
        </>
      );
    }
  } else {
    const text = fitText(title, G.maxOutsideLabel - (solid ? 15 : 0), G.font, weight);
    const tw = measureText(text, G.font, weight);
    label = (
      <>
        <rect x={x2} y={y - 2} width={G.labelGap + tw + (solid ? 16 : 2)} height={h + 4} fill="transparent" />
        <text x={x2 + G.labelGap} y={y + h / 2 + 4.2} fontSize={G.font} fontWeight={weight} fill={theme.ink} {...halo(theme)}>{text}</text>
        {solid && <Star x={x2 + G.labelGap + tw + 5} y={y + h / 2} fill={color} />}
      </>
    );
  }

  return (
    <g data-id={ev.id} className="tl-item" style={{ cursor: 'pointer' }}>
      {shape ? (
        <path className="tl-shape" d={shape} fill={fill} />
      ) : (
        <rect className="tl-shape" x={x1} y={y} width={w} height={h} rx={r} fill={fill} />
      )}
      {!full && <rect x={x1} y={y} width={3} height={h} rx={1.5} fill={color} />}
      {label}
      {selected && (
        <rect x={x1 - 2.5} y={y - 2.5} width={w + 5} height={h + 5} rx={r + 2.5} fill="none" stroke={theme.accent} strokeWidth={2} pointerEvents="none" />
      )}
      {selected && interactive && (
        <>
          <Handle x={x1} y={y} h={h} side="start" theme={theme} inner={Math.min(12, w / 4)} />
          {!it.ongoing && <Handle x={x2} y={y} h={h} side="end" theme={theme} inner={Math.min(12, w / 4)} />}
        </>
      )}
    </g>
  );
}

/** `inner` is how far the grab area reaches into the bar: little on a short bar, so its middle can still be dragged. */
function Handle({ x, y, h, side, theme, inner }: { x: number; y: number; h: number; side: 'start' | 'end'; theme: Theme; inner: number }): ReactNode {
  const outer = 14;
  return (
    <g data-handle={side} style={{ cursor: 'ew-resize' }}>
      <rect x={side === 'start' ? x - outer : x - inner} y={y - 6} width={outer + inner} height={h + 12} fill="transparent" />
      <rect x={x - 3} y={y + 3} width={6} height={h - 6} rx={3} fill={theme.surface} stroke={theme.accent} strokeWidth={1.75} />
    </g>
  );
}

function Star({ x, y, fill }: { x: number; y: number; fill: string }): ReactNode {
  return (
    <path
      transform={`translate(${x},${y - 5.2}) scale(0.44)`}
      d="M12 1.6l3.1 6.5 7.1.9-5.2 4.9 1.3 7-6.3-3.4-6.3 3.4 1.3-7L1.8 9l7.1-.9z"
      fill={fill}
      pointerEvents="none"
    />
  );
}

function Point({ it, cx, y, theme, selected }: { it: PlacedItem; cx: number; y: number; theme: Theme; selected: boolean }): ReactNode {
  const { ev, color } = it;
  const cy = y + G.barH / 2;
  const weight = ev.important ? 600 : 500;
  const text = fitText(ev.title, G.maxOutsideLabel - (ev.important ? 15 : 0), G.font, weight);
  const tw = measureText(text, G.font, weight);
  const r = G.pointR;
  const tx = cx + r + G.labelGap;
  return (
    <g data-id={ev.id} className="tl-item" style={{ cursor: 'pointer' }}>
      <rect x={cx - r - 4} y={y - 2} width={r * 2 + G.labelGap + tw + 10} height={G.barH + 4} fill="transparent" />
      {selected && <rect x={cx - r - 5} y={y - 2} width={r * 2 + G.labelGap + tw + 12 + (ev.important ? 14 : 0)} height={G.barH + 4} rx={8} fill="none" stroke={theme.accent} strokeWidth={2} />}
      {ev.emoji ? (
        <text x={cx} y={cy + 5} fontSize={14} textAnchor="middle">{ev.emoji}</text>
      ) : (
        <rect
          className="tl-shape"
          x={cx - r * 0.78}
          y={cy - r * 0.78}
          width={r * 1.56}
          height={r * 1.56}
          rx={2}
          transform={`rotate(45 ${cx} ${cy})`}
          fill={color}
          stroke={theme.surface}
          strokeWidth={1.5}
        />
      )}
      <text x={tx} y={cy + 4.2} fontSize={G.font} fontWeight={weight} fill={theme.ink} {...halo(theme)}>{text}</text>
      {ev.important && <Star x={tx + tw + 5} y={cy} fill={color} />}
    </g>
  );
}

// ---------------------------------------------------------------- whole picture (export, tests)

/** Header and lanes in one SVG, for PNG/SVG export and for rendering outside the browser. */
/** Space around the drawing in a picture. */
export const EXPORT_PAD = 24;

/**
 * The timeline as a picture: a title block, then the drawing in a framed card with room around
 * it, so it stands by itself when it is posted or printed.
 */
export function TimelineExportSvg(props: DrawProps & { title?: string; subtitle?: string; description?: string }): ReactNode {
  const { layout, view, theme, title, subtitle } = props;
  const pad = EXPORT_PAD;
  const description = title && props.description ? fitText(props.description.replace(/\s+/g, ' ').trim(), view.width - 8, 13, 450) : '';
  const titleH = title ? (description ? 84 : 62) : 0;
  const hh = headerHeight(layout);
  const inner = hh + Math.max(layout.height, 40) + 1;
  const width = view.width + pad * 2;
  const height = pad + titleH + inner + pad;
  const clip = 'tl-export-clip';
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={FONT_STACK}>
      <rect width={width} height={height} fill={theme.bg} />
      {title && (
        <g>
          <text x={pad + 2} y={pad + 22} fontSize={24} fontWeight={750} fill={theme.ink} letterSpacing={-0.4}>{fitText(title, view.width - 8, 24, 750)}</text>
          {subtitle && <text x={pad + 2} y={pad + 44} fontSize={13} fontWeight={500} fill={theme.ink3}>{subtitle}</text>}
          {description && <text x={pad + 2} y={pad + 65} fontSize={13} fontWeight={450} fill={theme.ink2}>{description}</text>}
        </g>
      )}
      <defs>
        <clipPath id={clip}>
          <rect x={0} y={0} width={view.width} height={inner} rx={12} />
        </clipPath>
      </defs>
      <g transform={`translate(${pad},${pad + titleH})`}>
        <g clipPath={`url(#${clip})`}>
          <rect width={view.width} height={inner} fill={theme.surface} />
          <HeaderLayer {...props} interactive={false} selectedId={null} />
          <g transform={`translate(0,${hh})`}>
            <BodyLayer {...props} interactive={false} selectedId={null} />
          </g>
        </g>
        <rect x={0.5} y={0.5} width={view.width - 1} height={inner - 1} rx={12} fill="none" stroke={theme.lineStrong} />
      </g>
    </svg>
  );
}
