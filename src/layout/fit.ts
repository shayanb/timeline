import { extentOf } from '../model/doc';
import { PRESENT, type TimelineDoc, type TimelineEvent } from '../model/types';
import { G, computeLayout } from './pack';

export const MIN_PX_PER_DAY = 0.0015;
export const MAX_PX_PER_DAY = 64;

export interface Fit {
  start: number;
  pxPerDay: number;
}

/**
 * The zoom that shows every event with its label inside `width`.
 * Labels have a fixed pixel width, so the answer is searched for rather than computed.
 */
export function fitView(doc: TimelineDoc, events: TimelineEvent[], width: number, today: number): Fit {
  const padL = 14;
  const padR = 18;
  const ext = extentOf(events, today);
  if (!ext || width <= padL + padR + 40) {
    const pxPerDay = Math.max(width, 320) / (365.25 * 6);
    return { start: today - (Math.max(width, 320) / pxPerDay) * 0.6, pxPerDay };
  }
  let { s, e } = ext;
  // Show today when the timeline reaches close to it.
  const reachesNow = events.some((ev) => ev.end === PRESENT) || today - e < Math.max((e - s) * 0.2, 400);
  if (reachesNow && today > e) e = today;
  if (today < s && s - today < 400) s = today;
  const span = Math.max(e - s + 1, 14);

  const overflow = (p: number): number => {
    const layout = computeLayout({ doc, events, pxPerDay: p, today });
    const start = s - padL / p;
    let right = (e + 1 - start) * p;
    for (const lane of layout.lanes) {
      if (lane.collapsed) continue;
      for (const it of lane.items) {
        const label = Math.min(it.labelW, G.maxOutsideLabel);
        const x =
          it.kind === 'bar'
            ? (it.e + 1 - start) * p + (it.label === 'right' ? G.labelGap + label : 0)
            : (it.s + 0.5 - start) * p + G.pointR + G.labelGap + label;
        if (x > right) right = x;
      }
    }
    for (const m of layout.life) {
      const x = (m.day + 0.5 - start) * p + Math.min(m.labelW, G.maxOutsideLabel) + 16;
      if (x > right) right = x;
    }
    // Room for the Today flag.
    if (reachesNow) right = Math.max(right, (today + 0.5 - start) * p + 52);
    return right - (width - padR);
  };

  let hi = (width - padL - padR) / span;
  let lo = hi / 12;
  if (overflow(hi) > 0) {
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) / 2;
      if (overflow(mid) > 0) hi = mid;
      else lo = mid;
    }
    hi = lo;
  }
  // Long labels near the right edge must not squeeze the whole timeline into a corner:
  // the events themselves always get most of the width, and such labels run off the edge instead.
  hi = Math.max(hi, ((width - padL - padR) * (width < 720 ? 0.62 : 0.72)) / span);
  const pxPerDay = Math.min(Math.max(hi, MIN_PX_PER_DAY), MAX_PX_PER_DAY);
  return { start: s - padL / pxPerDay, pxPerDay };
}
