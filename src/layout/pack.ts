import { precisionOf } from '../model/dates';
import { colorOf, childrenMap, laneKey, spanOf, NEUTRAL_COLOR } from '../model/doc';
import { PRESENT, UNCATEGORIZED, type TimelineDoc, type TimelineEvent } from '../model/types';
import { measureText } from './measure';

/** Sizes in pixels. One place, so the drawing and the layout can't drift apart. */
export const G = {
  rowH: 30,
  barH: 22,
  laneHead: 26,
  lanePad: 10,
  collapsedH: 14,
  labelGap: 6,
  maxOutsideLabel: 220,
  insidePad: 9,
  minBar: 5,
  pointR: 6,
  font: 12,
  lifeRowH: 22,
  lifeFont: 11,
  /** Free space kept between two neighbours on a row. */
  breathing: 10,
} as const;

export const TODAY_LABEL = 'Today';

export type LabelMode = 'inside' | 'right';

export interface PlacedItem {
  ev: TimelineEvent;
  kind: 'bar' | 'point';
  /** First and last day (inclusive), as day numbers. */
  s: number;
  e: number;
  ongoing: boolean;
  row: number;
  depth: number;
  label: LabelMode;
  /** Width of the full title in px. */
  labelW: number;
  color: string;
  childCount: number;
  /** A parent whose children are folded away. */
  folded: boolean;
}

export interface LaneLayout {
  id: string;
  name: string;
  color: string;
  collapsed: boolean;
  items: PlacedItem[];
  rows: number;
  y: number;
  height: number;
  /** Events in the lane, including ones hidden inside a collapsed lane. */
  count: number;
}

export interface LifeMark {
  ev: TimelineEvent;
  day: number;
  row: number;
  color: string;
  labelW: number;
}

export interface TimelineLayout {
  lanes: LaneLayout[];
  life: LifeMark[];
  lifeRows: number;
  /** Row of the Today flag among the life-event flags. */
  todayRow: number;
  /** Height of all lanes together. */
  height: number;
  /** The zoom step the rows were packed for. */
  q: number;
}

export interface LayoutInput {
  doc: TimelineDoc;
  /** Events to draw, after filters. */
  events: TimelineEvent[];
  pxPerDay: number;
  today: number;
  /** Parents whose children are folded away. */
  collapsedParents?: ReadonlySet<string>;
  /** Show lanes for categories that have no visible events. */
  showEmptyLanes?: boolean;
}

/**
 * Rows are packed for a zoom level rounded down to a step, so a small zoom change
 * doesn't reshuffle them. Rounding down is the safe side: labels are given at least
 * the room they need at any zoom inside the step.
 */
export function quantize(pxPerDay: number): number {
  const steps = 3; // per doubling
  return Math.pow(2, Math.floor(Math.log2(pxPerDay) * steps) / steps);
}

interface Block {
  ev: TimelineEvent;
  left: number; // in days
  right: number;
  rows: number;
  item: PlacedItem;
  children: Block[];
  /** Row offset of each child block inside this block. */
  childRows: number[];
}

/** The title as drawn: a folded parent says how many events it hides. */
export function shownTitle(ev: TimelineEvent, foldedCount = 0): string {
  return foldedCount ? `${ev.title} (+${foldedCount})` : ev.title;
}

function titleWidth(ev: TimelineEvent, hasChildren: boolean, foldedCount: number): number {
  const weight = ev.important || hasChildren ? 600 : 500;
  return measureText(shownTitle(ev, foldedCount), G.font, weight) + (ev.important ? 15 : 0);
}

export function computeLayout(input: LayoutInput): TimelineLayout {
  const { doc, events, pxPerDay, today } = input;
  const q = quantize(pxPerDay);
  const kids = childrenMap(events);
  const collapsedParents = input.collapsedParents ?? new Set<string>();
  const visibleIds = new Set(events.map((e) => e.id));

  const trims = new Map<string, number>();
  const build = (ev: TimelineEvent, depth: number, lane: string): Block => {
    const span = spanOf(ev, today);
    const { s, ongoing } = span;
    const e = trims.get(ev.id) ?? span.e;
    const kind: 'bar' | 'point' = ev.type === 'range' ? 'bar' : 'point';
    // Children stay with their parent when they share its lane; others are drawn in their own lane.
    const ownKids = kind === 'bar' ? (kids.get(ev.id) ?? []).filter((c) => c.type !== 'life' && laneKey(c, doc) === lane) : [];
    const labelW = titleWidth(ev, ownKids.length > 0, collapsedParents.has(ev.id) ? ownKids.length : 0);
    const item: PlacedItem = {
      ev, kind, s, e, ongoing, row: 0, depth, label: 'right', labelW,
      color: colorOf(doc, ev), childCount: ownKids.length, folded: ownKids.length > 0 && collapsedParents.has(ev.id),
    };
    let left: number;
    let right: number;
    if (kind === 'bar') {
      const barW = Math.max((e - s + 1) * q, G.minBar);
      const chrome = ownKids.length ? 16 : 0;
      const fits = barW >= labelW + chrome + G.insidePad * 2;
      item.label = fits || barW >= 130 ? 'inside' : 'right';
      left = s;
      right = s + barW / q;
      if (item.label === 'right') right += (G.labelGap + Math.min(labelW, G.maxOutsideLabel)) / q;
    } else {
      left = s + 0.5 - (G.pointR + 1) / q;
      right = s + 0.5 + (G.pointR + G.labelGap + Math.min(labelW, G.maxOutsideLabel)) / q;
    }
    // Text needs air before the next thing; two bars with their titles inside may touch.
    if (item.label === 'right' || kind === 'point') right += G.breathing / q;

    const block: Block = { ev, left, right, rows: 1, item, children: [], childRows: [] };
    if (ownKids.length && !collapsedParents.has(ev.id)) {
      handovers(ownKids, today, trims);
      block.children = ownKids.map((c) => build(c, depth + 1, lane));
      const packed = packRows(block.children, false);
      block.childRows = packed.rows;
      block.rows = 1 + packed.count;
      for (const c of block.children) {
        block.left = Math.min(block.left, c.left);
        block.right = Math.max(block.right, c.right);
      }
    }
    return block;
  };

  const flatten = (block: Block, row: number, out: PlacedItem[]) => {
    block.item.row = row;
    out.push(block.item);
    block.children.forEach((c, i) => flatten(c, row + 1 + block.childRows[i], out));
  };

  const lanes: LaneLayout[] = [];
  const laneDefs = [
    ...doc.categories.filter((c) => !c.hidden).map((c) => ({ id: c.id, name: c.name, color: c.color, collapsed: !!c.collapsed })),
    { id: UNCATEGORIZED, name: 'Other', color: NEUTRAL_COLOR, collapsed: false },
  ];
  const byLane = new Map<string, TimelineEvent[]>();
  for (const ev of events) {
    if (ev.type === 'life') continue;
    const key = laneKey(ev, doc);
    (byLane.get(key) ?? byLane.set(key, []).get(key)!).push(ev);
  }

  let y = 0;
  for (const def of laneDefs) {
    const laneEvents = byLane.get(def.id) ?? [];
    // A lane with nothing to draw is shown only for a category that has no events at all yet.
    if (!laneEvents.length && (def.id === UNCATEGORIZED || !input.showEmptyLanes || doc.events.some((e) => e.categoryId === def.id))) continue;
    // Top level: no parent, or the parent is filtered out, in another lane, or not a range.
    const tops = laneEvents.filter((ev) => {
      if (!ev.parentId || !visibleIds.has(ev.parentId)) return true;
      const parent = events.find((p) => p.id === ev.parentId)!;
      return parent.type !== 'range' || laneKey(parent, doc) !== def.id;
    });
    handovers(tops, today, trims);
    const blocks = tops.map((ev) => build(ev, 0, def.id));
    const packed = packRows(blocks, true);
    const items: PlacedItem[] = [];
    blocks.forEach((b, i) => flatten(b, packed.rows[i], items));
    const rows = Math.max(packed.count, 1);
    const height = G.laneHead + (def.collapsed ? G.collapsedH : rows * G.rowH) + G.lanePad;
    lanes.push({ ...def, items, rows, y, height, count: laneEvents.length });
    y += height;
  }

  // Life events: a line across every lane, with a label flag in the header band.
  // The Today flag is packed with them so it never sits on top of one.
  const flags: Array<{ ev: TimelineEvent | null; day: number; labelW: number }> = events
    .filter((ev) => ev.type === 'life')
    .map((ev) => ({ ev, day: spanOf(ev, today).s, labelW: measureText(ev.title, G.lifeFont, 600) + (ev.important ? 13 : 0) }));
  flags.push({ ev: null, day: today, labelW: measureText(TODAY_LABEL, G.lifeFont, 600) });
  flags.sort((a, b) => a.day - b.day);
  const lifeEnds: number[] = [];
  const life: LifeMark[] = [];
  let todayRow = 0;
  for (const { ev, day, labelW } of flags) {
    const right = day + (Math.min(labelW, G.maxOutsideLabel) + 22) / q;
    let row = lifeEnds.findIndex((end) => end <= day);
    if (row === -1) row = lifeEnds.length;
    lifeEnds[row] = right;
    if (ev) life.push({ ev, day, row, color: colorOf(doc, ev), labelW });
    else todayRow = row;
  }

  return { lanes, life, lifeRows: lifeEnds.length, todayRow, height: y, q };
}

/**
 * "Stockholm until 2014-09" followed by "Berlin from 2014-09" means one handed over to the other,
 * not a month of both. When a period's end is only known to the month or year and a sibling starts
 * inside that last month or year, the first is drawn up to the day before the second starts.
 */
function handovers(siblings: TimelineEvent[], today: number, trims: Map<string, number>): void {
  const bars = siblings.filter((ev) => ev.type === 'range').map((ev) => ({ ev, ...spanOf(ev, today) }));
  for (const a of bars) {
    if (!a.ev.end || a.ev.end === PRESENT) continue;
    const precision = precisionOf(a.ev.end);
    if (precision === 'day') continue;
    const unit = precision === 'month' ? 31 : 366;
    let cut = Infinity;
    for (const b of bars) {
      if (b.ev.id !== a.ev.id && b.s > a.s && b.s <= a.e && a.e - b.s < unit) cut = Math.min(cut, b.s - 1);
    }
    if (isFinite(cut)) trims.set(a.ev.id, Math.max(cut, a.s));
  }
}

/** Greedy packing: each block takes the lowest run of rows that is free at its left edge. */
function packRows(blocks: Block[], useHints: boolean): { rows: number[]; count: number } {
  const order = blocks
    .map((_, i) => i)
    .sort((a, b) => blocks[a].left - blocks[b].left || blocks[b].right - blocks[a].right);
  const ends: number[] = [];
  const rows: number[] = new Array(blocks.length).fill(0);
  const free = (row: number, h: number, left: number) => {
    for (let r = row; r < row + h; r++) if ((ends[r] ?? -Infinity) > left + 1e-6) return false;
    return true;
  };
  for (const i of order) {
    const b = blocks[i];
    let row = -1;
    const hint = useHints && typeof b.ev.row === 'number' && b.ev.row >= 0 && b.ev.row < 40 ? Math.floor(b.ev.row) : -1;
    if (hint >= 0 && free(hint, b.rows, b.left)) row = hint;
    if (row < 0) {
      row = 0;
      while (!free(row, b.rows, b.left)) row++;
    }
    for (let r = row; r < row + b.rows; r++) ends[r] = b.right;
    rows[i] = row;
  }
  return { rows, count: ends.length };
}
