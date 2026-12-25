import { nextColor, normalizeColor } from './colors';
import { endDay, isValidDate, startDay, todayDay } from './dates';
import { PRESENT, UNCATEGORIZED, type Category, type TimelineDoc, type TimelineEvent } from './types';

export function uid(prefix = ''): string {
  const rnd =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return prefix + rnd;
}

export function slug(s: string): string {
  return (
    s
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '') || 'item'
  );
}

export function emptyDoc(title = 'My timeline'): TimelineDoc {
  const now = new Date().toISOString();
  return { format: 'timeline', version: 2, id: uid('t_'), title, categories: [], events: [], createdAt: now, updatedAt: now };
}

export function categoryOf(doc: TimelineDoc, ev: TimelineEvent): Category | undefined {
  return ev.categoryId ? doc.categories.find((c) => c.id === ev.categoryId) : undefined;
}

export const NEUTRAL_COLOR = '#7b8494';

export function colorOf(doc: TimelineDoc, ev: TimelineEvent): string {
  return ev.color || categoryOf(doc, ev)?.color || NEUTRAL_COLOR;
}

/** Finds a category by name (case-insensitive) or id, or makes one. Returns its id. */
export function ensureCategory(categories: Category[], nameOrId: string, color?: string): string {
  const key = nameOrId.trim();
  const found = categories.find((c) => c.id === key || c.name.toLowerCase() === key.toLowerCase());
  if (found) return found.id;
  let id = slug(key);
  while (categories.some((c) => c.id === id)) id += '-2';
  categories.push({ id, name: prettyName(key), color: color ? normalizeColor(color) : nextColor(categories.map((c) => c.color)) });
  return id;
}

/** "career" becomes "Career"; names that already have capitals are left alone. */
export function prettyName(name: string): string {
  if (name !== name.toLowerCase()) return name;
  return name.replace(/(^|[\s_-])(\p{L})/gu, (_, sep: string, ch: string) => (sep === '_' ? ' ' : sep) + ch.toUpperCase());
}

export interface Span {
  /** First day, as a day number. */
  s: number;
  /** Last day, inclusive. */
  e: number;
  ongoing: boolean;
}

export function spanOf(ev: TimelineEvent, today = todayDay()): Span {
  const s = startDay(ev.start, today);
  if (ev.type !== 'range') return { s, e: s, ongoing: false };
  const ongoing = ev.end === PRESENT;
  // A range with no end covers what its start string covers: "2020" is the whole year.
  let e = ongoing ? Math.max(today, s) : endDay(ev.end || ev.start, today);
  if (!(e >= s)) e = s;
  return { s, e, ongoing };
}

export function childrenMap(events: TimelineEvent[]): Map<string, TimelineEvent[]> {
  const ids = new Set(events.map((e) => e.id));
  const map = new Map<string, TimelineEvent[]>();
  for (const ev of events) {
    if (ev.parentId && ids.has(ev.parentId) && ev.parentId !== ev.id) {
      const list = map.get(ev.parentId) ?? [];
      list.push(ev);
      map.set(ev.parentId, list);
    }
  }
  return map;
}

/** True if making `parentId` the parent of `id` would loop. */
export function wouldCycle(events: TimelineEvent[], id: string, parentId: string): boolean {
  const byId = new Map(events.map((e) => [e.id, e]));
  let cur: string | undefined = parentId;
  for (let i = 0; cur && i < 100; i++) {
    if (cur === id) return true;
    cur = byId.get(cur)?.parentId;
  }
  return false;
}

export function laneKey(ev: TimelineEvent, doc: TimelineDoc): string {
  return ev.categoryId && doc.categories.some((c) => c.id === ev.categoryId) ? ev.categoryId : UNCATEGORIZED;
}

/** Day range that covers every event, or null for an empty timeline. */
export function extentOf(events: TimelineEvent[], today = todayDay()): { s: number; e: number } | null {
  let s = Infinity;
  let e = -Infinity;
  for (const ev of events) {
    const sp = spanOf(ev, today);
    if (isNaN(sp.s)) continue;
    s = Math.min(s, sp.s);
    e = Math.max(e, sp.e);
  }
  return isFinite(s) ? { s, e } : null;
}

/** Control characters break exported files; nothing a person types needs them. */
const clean = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();

/**
 * Makes every field of an event the type the app expects. Files and shared links come from outside,
 * and one stray object where text should be must not be able to break the drawing.
 */
function sanitizeEvent(ev: TimelineEvent): void {
  const e = ev as unknown as Record<string, unknown>;
  for (const key of ['title', 'notes', 'emoji', 'url', 'source', 'color', 'id', 'parentId', 'categoryId', 'start', 'end']) {
    const v = e[key];
    if (v === undefined) continue;
    if (typeof v === 'number' && isFinite(v) && key !== 'emoji' && key !== 'color') e[key] = String(v);
    else if (typeof v !== 'string') delete e[key];
  }
  if (typeof e.title === 'string') e.title = clean(e.title);
  if (typeof e.notes === 'string') e.notes = (e.notes as string).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  if (typeof e.emoji === 'string') e.emoji = Array.from(clean(e.emoji)).slice(0, 4).join('') || undefined;
  if (typeof e.url === 'string' && !/^https?:\/\//i.test(e.url)) delete e.url;
  if (e.important !== undefined && e.important !== true) delete e.important;
  if (e.row !== undefined && !(typeof e.row === 'number' && isFinite(e.row) && e.row >= 0)) delete e.row;
  if (e.place !== undefined) {
    const p = e.place as Record<string, unknown> | null;
    if (!p || typeof p !== 'object' || Array.isArray(p)) delete e.place;
    else {
      const place: Record<string, unknown> = {};
      if (typeof p.city === 'string' && p.city.trim()) place.city = clean(p.city);
      if (typeof p.country === 'string' && p.country.trim()) place.country = clean(p.country);
      if (typeof p.lat === 'number' && typeof p.lng === 'number' && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180) {
        place.lat = p.lat;
        place.lng = p.lng;
      }
      if (Object.keys(place).length) e.place = place;
      else delete e.place;
    }
  }
  for (const key of Object.keys(e)) if (e[key] === undefined) delete e[key];
}

export interface Problem {
  eventId?: string;
  message: string;
}

/**
 * Cleans a document in place so the rest of the app can rely on it:
 * unique ids, valid dates, known categories, no dangling or looping parents.
 * Returns what it had to fix.
 */
export function repairDoc(doc: TimelineDoc): Problem[] {
  const problems: Problem[] = [];
  const seen = new Set<string>();
  doc.title = typeof doc.title === 'string' && doc.title.trim() ? clean(doc.title) : 'Untitled timeline';
  if (typeof doc.description !== 'string') delete doc.description;
  if (typeof doc.birthDate !== 'string' || !isValidDate(doc.birthDate)) delete doc.birthDate;
  doc.categories = (Array.isArray(doc.categories) ? doc.categories : []).filter((c) => c && typeof c === 'object' && typeof c.name === 'string' && c.name.trim());
  const catIds = new Set<string>();
  for (const c of doc.categories) {
    c.name = clean(c.name);
    c.color = normalizeColor(typeof c.color === 'string' ? c.color : undefined);
    if (typeof c.id !== 'string' || !c.id) c.id = slug(c.name);
    while (catIds.has(c.id)) c.id += '-2';
    catIds.add(c.id);
    if (c.hidden !== true) delete c.hidden;
    if (c.collapsed !== true) delete c.collapsed;
  }
  doc.events = (Array.isArray(doc.events) ? doc.events : []).filter((ev) => {
    if (!ev || typeof ev !== 'object') return false;
    sanitizeEvent(ev);
    if (typeof ev.title !== 'string' || !ev.title.trim()) {
      problems.push({ message: 'Dropped an event with no title.' });
      return false;
    }
    if (!isValidDate(ev.start)) {
      problems.push({ message: `Dropped "${ev.title}": no readable start date.` });
      return false;
    }
    return true;
  });
  for (const ev of doc.events) {
    if (!ev.id || seen.has(ev.id)) ev.id = uid('e_');
    seen.add(ev.id);
    if (ev.type !== 'range' && ev.type !== 'milestone' && ev.type !== 'life') ev.type = 'range';
    if (ev.type !== 'range') delete ev.end;
    if (ev.end && ev.end !== PRESENT && !isValidDate(ev.end)) delete ev.end;
    if (ev.end && ev.end !== PRESENT && endDay(ev.end) < startDay(ev.start)) {
      problems.push({ eventId: ev.id, message: `"${ev.title}" ended before it started; the dates were swapped.` });
      [ev.start, ev.end] = [ev.end, ev.start];
    }
    if (ev.color) ev.color = normalizeColor(ev.color);
    if (ev.categoryId && !doc.categories.some((c) => c.id === ev.categoryId)) delete ev.categoryId;
  }
  for (const ev of doc.events) {
    if (!ev.parentId) continue;
    if (!seen.has(ev.parentId) || wouldCycle(doc.events, ev.id, ev.parentId)) delete ev.parentId;
  }
  return problems;
}

export function sortByStart(events: TimelineEvent[]): TimelineEvent[] {
  return [...events].sort((a, b) => startDay(a.start) - startDay(b.start) || a.title.localeCompare(b.title));
}
