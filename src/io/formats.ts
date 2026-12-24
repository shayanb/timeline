import { dump, load } from 'js-yaml';
import Papa from 'papaparse';
import { childrenMap } from '../model/doc';
import type { TimelineDoc } from '../model/types';
import { ImportError, recordsToImport, structuredToImport, type ImportResult } from './common';

// ------------------------------------------------------------------ YAML / JSON

export function importYaml(text: string, source = 'YAML file'): ImportResult {
  let data: unknown;
  try {
    data = load(text);
  } catch (err) {
    throw new ImportError(`The YAML could not be read: ${(err as Error).message.split('\n')[0]}`);
  }
  return structuredToImport(data, source);
}

export function importJson(text: string, source = 'JSON file'): ImportResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new ImportError(`The JSON could not be read: ${(err as Error).message}`);
  }
  return structuredToImport(data, source);
}

/** Drops empty fields and keeps a stable, readable key order. */
function cleanDoc(doc: TimelineDoc): Record<string, unknown> {
  const strip = <T extends object>(o: T): Partial<T> => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o)) {
      if (v === undefined || v === null || v === '' || v === false) continue;
      if (typeof v === 'object' && !Array.isArray(v)) {
        const inner = strip(v as object);
        if (Object.keys(inner).length) out[k] = inner;
      } else out[k] = v;
    }
    return out as Partial<T>;
  };
  return {
    format: 'timeline',
    version: 2,
    title: doc.title,
    ...(doc.description ? { description: doc.description } : {}),
    ...(doc.birthDate ? { birthDate: doc.birthDate } : {}),
    categories: doc.categories.map((c) => strip({ id: c.id, name: c.name, color: c.color, hidden: c.hidden, collapsed: c.collapsed })),
    events: doc.events.map((e) =>
      strip({
        id: e.id, title: e.title, type: e.type, start: e.start, end: e.end, categoryId: e.categoryId, color: e.color,
        important: e.important, parentId: e.parentId, place: e.place, notes: e.notes, emoji: e.emoji, row: e.row, url: e.url, source: e.source,
      }),
    ),
  };
}

export function exportYaml(doc: TimelineDoc): string {
  return dump(cleanDoc(doc), { lineWidth: 120, noRefs: true });
}

export function exportJson(doc: TimelineDoc, pretty = true): string {
  return JSON.stringify(cleanDoc(doc), null, pretty ? 2 : undefined);
}

// ------------------------------------------------------------------ CSV

export function parseCsv(text: string): Record<string, string>[] {
  const res = Papa.parse<Record<string, string>>(text.replace(/^\uFEFF/, ''), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.trim(),
  });
  return res.data;
}

export function importCsv(text: string, source = 'CSV file'): ImportResult {
  const rows = parseCsv(text);
  if (!rows.length) throw new ImportError('The CSV has no rows.');
  const headers = Object.keys(rows[0]).map((h) => h.toLowerCase());
  if (!headers.some((h) => ['title', 'name', 'summary', 'event'].includes(h))) {
    throw new ImportError('The CSV needs a "title" column and a "start" column. Found: ' + Object.keys(rows[0]).join(', '));
  }
  return recordsToImport(rows, { source });
}

/** Same column names the old app used, so the file opens there and in a spreadsheet. */
export const CSV_COLUMNS = [
  'id', 'title', 'start', 'end', 'type', 'category', 'color', 'isImportant', 'isParent', 'parentId',
  'row', 'location_city', 'location_country', 'lat', 'lng', 'metadata', 'emoji', 'url',
] as const;

export function exportCsv(doc: TimelineDoc): string {
  const kids = childrenMap(doc.events);
  const rows = doc.events.map((e) => {
    const cat = doc.categories.find((c) => c.id === e.categoryId);
    return {
      id: e.id,
      title: e.title,
      start: e.start,
      end: e.type === 'range' ? (e.end ?? e.start) : e.start,
      type: e.type,
      category: cat?.name ?? '',
      color: e.color ?? cat?.color ?? '',
      isImportant: e.important ? 'true' : 'false',
      isParent: kids.has(e.id) ? 'true' : 'false',
      parentId: e.parentId ?? '',
      row: e.row ?? '',
      location_city: e.place?.city ?? '',
      location_country: e.place?.country ?? '',
      lat: e.place?.lat ?? '',
      lng: e.place?.lng ?? '',
      metadata: e.notes ?? '',
      emoji: e.emoji ?? '',
      url: e.url ?? '',
    };
  });
  return Papa.unparse(rows, { columns: [...CSV_COLUMNS] });
}
