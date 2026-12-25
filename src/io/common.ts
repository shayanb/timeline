import { normalizeColor, parseColor, toHex } from '../model/colors';
import { normalizeDate } from '../model/dates';
import { ensureCategory, repairDoc, slug, uid } from '../model/doc';
import { PRESENT, type Category, type EventType, type Place, type TimelineDoc, type TimelineEvent } from '../model/types';

/** What every importer hands to the review step. Nothing touches the timeline until the person confirms. */
export interface ImportResult {
  /** Shown to the person: "YAML file", "LinkedIn export", … */
  source: string;
  title?: string;
  birthDate?: string;
  categories: Category[];
  events: TimelineEvent[];
  warnings: string[];
}

export class ImportError extends Error {}

type Raw = Record<string, unknown>;

const str = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  const s = String(v).trim();
  return /^(null|undefined)$/i.test(s) ? '' : s;
};

const bool = (v: unknown): boolean => v === true || v === 1 || /^(true|1|yes|y)$/i.test(str(v));

const num = (v: unknown): number | undefined => {
  if (typeof v === 'number' && isFinite(v)) return v;
  const s = str(v);
  if (s === '' || isNaN(Number(s))) return undefined;
  return Number(s);
};

/** First non-empty value among several possible field names, matched without regard to case, spaces or underscores. */
export function pick(rec: Raw, ...names: string[]): unknown {
  for (const name of names) {
    if (name in rec && rec[name] !== null && rec[name] !== undefined && String(rec[name]).trim() !== '') return rec[name];
  }
  const wanted = names.map(norm);
  for (const key of Object.keys(rec)) {
    if (wanted.includes(norm(key)) && rec[key] !== null && rec[key] !== undefined && String(rec[key]).trim() !== '') return rec[key];
  }
  return undefined;
}
const norm = (k: string) => k.toLowerCase().replace(/[\s_-]+/g, '');

function readType(rec: Raw, hasEnd: boolean): EventType {
  const t = str(pick(rec, 'type', 'kind')).toLowerCase();
  if (t === 'range' || t === 'period') return 'range';
  if (t === 'milestone' || t === 'point') return 'milestone';
  if (t === 'life' || t === 'life event' || t === 'lifeevent') return 'life';
  if (bool(pick(rec, 'life_event', 'lifeEvent'))) return 'life';
  return hasEnd ? 'range' : 'milestone';
}

function readPlace(rec: Raw): Place | undefined {
  const place: Place = {};
  const loc = rec.location ?? rec.place;
  if (loc && typeof loc === 'object') {
    const l = loc as Raw;
    place.city = str(l.city) || undefined;
    place.country = str(l.country) || undefined;
    place.lat = num(l.lat ?? l.latitude);
    place.lng = num(l.lng ?? l.lon ?? l.longitude);
  } else if (str(loc)) {
    // "City, Country" or just a country.
    const parts = str(loc).split(',').map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      place.city = parts[0];
      place.country = parts[parts.length - 1];
    } else {
      place.country = parts[0];
    }
  }
  const city = str(pick(rec, 'location_city', 'city'));
  const country = str(pick(rec, 'location_country', 'country'));
  if (city) place.city = city;
  if (country) place.country = country;
  const lat = num(pick(rec, 'lat', 'latitude'));
  const lng = num(pick(rec, 'lng', 'lon', 'longitude'));
  if (lat !== undefined && lng !== undefined) {
    place.lat = lat;
    place.lng = lng;
  }
  if (place.lat === undefined || place.lng === undefined) {
    delete place.lat;
    delete place.lng;
  }
  if (!place.city) delete place.city;
  if (!place.country) delete place.country;
  return Object.keys(place).length ? place : undefined;
}

export interface RecordOptions {
  source: string;
  /** Categories declared by the file itself ({id, name, color}). */
  categories?: Raw[];
  monthFirst?: boolean;
}

/**
 * Turns loosely shaped records into events. Reads every field name the old app wrote
 * (YAML, CSV, the AI prompt's CSV) plus the common ones from other tools.
 */
export function recordsToImport(records: unknown[], opts: RecordOptions): ImportResult {
  const warnings: string[] = [];
  const categories: Category[] = [];
  const declared = new Map<string, string>(); // file's category id -> our id
  for (const c of opts.categories ?? []) {
    const name = str(c.name) || str(c.id);
    if (!name) continue;
    const id = ensureCategory(categories, name, str(c.color) || undefined);
    declared.set(str(c.id) || name, id);
  }

  const events: TimelineEvent[] = [];
  const usedIds = new Set<string>();
  /** Colours seen per category, to settle on a lane colour afterwards. */
  const colorVotes = new Map<string, Map<string, number>>();
  const laneTint = new Map<string, string>();
  const parentRefs: Array<[TimelineEvent, string]> = [];
  const originalId = new Map<string, string>();

  records.forEach((r, index) => {
    if (!r || typeof r !== 'object') return;
    const rec = r as Raw;
    // A title is taken as written, so an event really called "null" survives.
    const rawTitle = pick(rec, 'title', 'name', 'summary', 'event');
    const title = rawTitle === null || rawTitle === undefined ? '' : String(rawTitle).trim();
    const startRaw = pick(rec, 'start', 'startDate', 'start_date', 'date', 'started', 'startedOn', 'from', 'begin');
    const start = normalizeDate(startRaw, { monthFirst: opts.monthFirst });
    if (!title && !str(startRaw)) return; // an empty row
    if (!title) {
      warnings.push(`Row ${index + 1} has no title and was skipped.`);
      return;
    }
    if (!start) {
      warnings.push(`"${title}" was skipped: ${str(startRaw) ? `the start date "${str(startRaw)}" could not be read` : 'it has no start date'}.`);
      return;
    }
    const endRaw = pick(rec, 'end', 'endDate', 'end_date', 'finished', 'finishedOn', 'to', 'until');
    let end = normalizeDate(endRaw, { monthFirst: opts.monthFirst, allowPresent: true });
    if (str(endRaw) && !end) warnings.push(`"${title}": the end date "${str(endRaw)}" could not be read and was left out.`);
    if (bool(pick(rec, 'ongoing', 'current', 'isCurrent'))) end = PRESENT;
    const distinctEnd = !!end && end !== start;
    const type = readType(rec, distinctEnd);

    let id = str(pick(rec, 'id', 'eventId', 'event_id', 'uid'));
    const fileId = id;
    if (!id || usedIds.has(id)) id = uid('e_');
    usedIds.add(id);
    if (fileId && !originalId.has(fileId)) originalId.set(fileId, id);

    const ev: TimelineEvent = { id, title, type, start };
    if (type === 'range' && distinctEnd) ev.end = end!;

    const catRaw = str(pick(rec, 'category', 'categoryId', 'category_id', 'lane', 'group'));
    if (catRaw) ev.categoryId = declared.get(catRaw) ?? ensureCategory(categories, catRaw);

    const colorRaw = str(pick(rec, 'color', 'colour'));
    if (colorRaw && parseColor(colorRaw)) {
      ev.color = normalizeColor(colorRaw);
      if (ev.categoryId) {
        const votes = colorVotes.get(ev.categoryId) ?? colorVotes.set(ev.categoryId, new Map()).get(ev.categoryId)!;
        votes.set(ev.color, (votes.get(ev.color) ?? 0) + 1);
      }
    }
    const tint = parseColor(str(rec.categoryBgColor));
    if (tint && ev.categoryId && !laneTint.has(ev.categoryId)) laneTint.set(ev.categoryId, toHex(tint));

    const notes = str(pick(rec, 'notes', 'metadata', 'description', 'details', 'note'));
    if (notes) ev.notes = notes;
    if (bool(pick(rec, 'important', 'isImportant', 'is_important', 'starred'))) ev.important = true;
    const emoji = str(rec.emoji);
    if (emoji) ev.emoji = emoji;
    const url = str(pick(rec, 'url', 'link'));
    if (/^https?:\/\//i.test(url)) ev.url = url;
    const place = readPlace(rec);
    if (place) ev.place = place;

    // The old app wrote a row for every event; only rows the person chose (_customRow) are kept as a hint.
    const row = num(rec.row);
    const custom = rec._customRow === undefined ? true : bool(rec._customRow);
    if (row !== undefined && row >= 0 && custom) ev.row = row;

    const parentRaw = str(pick(rec, 'parentId', 'parent_id', 'parent'));
    if (parentRaw) parentRefs.push([ev, parentRaw]);
    events.push(ev);
  });

  for (const [ev, ref] of parentRefs) {
    const target = originalId.get(ref);
    if (target && target !== ev.id) ev.parentId = target;
    else warnings.push(`"${ev.title}" names a parent ("${ref}") that is not in the file.`);
  }

  // Lane colour: what the file declared, else the old lane tint, else the colour most of its events use.
  const declaredIds = new Set(declared.values());
  for (const cat of categories) {
    if (declaredIds.has(cat.id) && (opts.categories ?? []).some((c) => str(c.color) && declared.get(str(c.id) || str(c.name)) === cat.id)) continue;
    const votes = colorVotes.get(cat.id);
    const top = votes ? [...votes.entries()].sort((a, b) => b[1] - a[1])[0] : undefined;
    if (laneTint.has(cat.id)) cat.color = laneTint.get(cat.id)!;
    else if (top) cat.color = top[0];
  }
  // An event only keeps its own colour when it differs from its lane's.
  for (const ev of events) {
    const cat = categories.find((c) => c.id === ev.categoryId);
    if (cat && ev.color && ev.color.toLowerCase() === cat.color.toLowerCase()) delete ev.color;
  }

  return { source: opts.source, categories, events, warnings };
}

/** Reads a parsed YAML or JSON value in any of the shapes we know. */
export function structuredToImport(data: unknown, source: string): ImportResult {
  if (Array.isArray(data)) return recordsToImport(data, { source });
  if (!data || typeof data !== 'object') throw new ImportError('This file has no events in it.');
  const obj = data as Raw;

  if (obj.format === 'timeline' && Array.isArray(obj.events)) {
    // Our own format: copy it, then run the same repairs a saved timeline gets.
    const doc = JSON.parse(JSON.stringify(obj)) as TimelineDoc;
    doc.categories = Array.isArray(doc.categories) ? doc.categories : [];
    for (const ev of doc.events) {
      if (ev && typeof ev === 'object') {
        ev.start = normalizeDate(ev.start) ?? ev.start;
        if (ev.end) ev.end = normalizeDate(ev.end, { allowPresent: true }) ?? undefined;
        if (!ev.id) ev.id = uid('e_');
      }
    }
    const problems = repairDoc(doc);
    return {
      source,
      title: str(doc.title) || undefined,
      birthDate: normalizeDate(doc.birthDate) ?? undefined,
      categories: doc.categories,
      events: doc.events,
      warnings: problems.map((p) => p.message),
    };
  }

  if (Array.isArray(obj.events)) {
    const result = recordsToImport(obj.events, { source, categories: Array.isArray(obj.categories) ? (obj.categories as Raw[]) : [] });
    result.title = str(obj.title) || undefined;
    return result;
  }
  throw new ImportError('This file is not a timeline: it has no list of events.');
}

/** A document ready to store, from an import. */
export function importToDoc(result: ImportResult, title?: string): TimelineDoc {
  const now = new Date().toISOString();
  const doc: TimelineDoc = {
    format: 'timeline',
    version: 2,
    id: uid('t_'),
    title: title || result.title || 'Imported timeline',
    categories: result.categories.map((c) => ({ ...c })),
    events: result.events.map((e) => ({ ...e })),
    createdAt: now,
    updatedAt: now,
  };
  if (result.birthDate) doc.birthDate = result.birthDate;
  repairDoc(doc);
  return doc;
}

export interface MergeSummary {
  added: number;
  skipped: number;
}

/** Adds imported events to an existing document. Categories match by name; exact duplicates are skipped. */
export function mergeImport(doc: TimelineDoc, result: ImportResult, selected?: ReadonlySet<string>): { doc: TimelineDoc; summary: MergeSummary } {
  const next: TimelineDoc = { ...doc, categories: doc.categories.map((c) => ({ ...c })), events: doc.events.map((e) => ({ ...e })) };
  const catMap = new Map<string, string>();
  const chosen = result.events.filter((e) => !selected || selected.has(e.id));
  const neededCats = new Set(chosen.map((e) => e.categoryId).filter(Boolean) as string[]);
  for (const c of result.categories) {
    if (!neededCats.has(c.id)) continue;
    catMap.set(c.id, ensureCategory(next.categories, c.name, c.color));
  }
  const key = (e: TimelineEvent) => `${e.title.trim().toLowerCase()}|${e.start}|${e.type}`;
  const existing = new Map(next.events.map((e) => [key(e), e.id]));
  const taken = new Set(next.events.map((e) => e.id));
  const idMap = new Map<string, string>();
  let added = 0;
  let skipped = 0;
  const fresh: TimelineEvent[] = [];
  for (const ev of chosen) {
    const dup = existing.get(key(ev));
    if (dup) {
      idMap.set(ev.id, dup);
      skipped++;
      continue;
    }
    const copy: TimelineEvent = { ...ev };
    if (taken.has(copy.id)) copy.id = uid('e_');
    taken.add(copy.id);
    idMap.set(ev.id, copy.id);
    if (copy.categoryId) copy.categoryId = catMap.get(copy.categoryId) ?? undefined;
    fresh.push(copy);
    added++;
  }
  for (const ev of fresh) {
    if (ev.parentId) ev.parentId = idMap.get(ev.parentId);
    if (!ev.parentId) delete ev.parentId;
  }
  next.events.push(...fresh);
  repairDoc(next);
  return { doc: next, summary: { added, skipped } };
}

export function isDuplicate(doc: TimelineDoc, ev: TimelineEvent): boolean {
  const k = `${ev.title.trim().toLowerCase()}|${ev.start}|${ev.type}`;
  return doc.events.some((e) => `${e.title.trim().toLowerCase()}|${e.start}|${e.type}` === k);
}

export { slug };
