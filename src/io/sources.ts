import { unzipSync, strFromU8 } from 'fflate';
import { normalizeDate } from '../model/dates';
import { ensureCategory, uid } from '../model/doc';
import { PRESENT, type Category, type Place, type TimelineEvent } from '../model/types';
import { ImportError, pick, recordsToImport, structuredToImport, type ImportResult } from './common';
import { importCsv, importJson, importYaml, parseCsv } from './formats';

/** A cheap look at parsed JSON: is it Google's location history? The reader itself is loaded only when needed. */
export function looksLikeGoogleTimeline(data: unknown): boolean {
  const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  if (Array.isArray(data)) return data.slice(0, 40).some((x) => obj(x) && 'startTime' in x && ('visit' in x || 'activity' in x || 'timelinePath' in x));
  if (!obj(data)) return false;
  if (Array.isArray(data.semanticSegments) || Array.isArray(data.timelineObjects)) return true;
  const first = Array.isArray(data.locations) ? data.locations[0] : null;
  return obj(first) && ('latitudeE7' in first || 'timestampMs' in first);
}

const GOOGLE_ZIP_ENTRY = /(^|\/)(Semantic Location History\/.+|Timeline|location-history|Records)\.json$/i;

/** A Google Takeout ZIP holds one file per month; they are read as one history. */
async function importGoogleZip(bytes: Uint8Array): Promise<ImportResult | null> {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => GOOGLE_ZIP_ENTRY.test(f.name) && f.originalSize < 80_000_000 });
  } catch {
    return null;
  }
  const paths = Object.keys(files);
  if (!paths.length) return null;
  const monthly: unknown[] = [];
  let single: unknown = null;
  for (const path of paths) {
    let data: unknown;
    try {
      data = JSON.parse(strFromU8(files[path]));
    } catch {
      continue;
    }
    const objects = data && typeof data === 'object' ? (data as Record<string, unknown>).timelineObjects : null;
    if (Array.isArray(objects)) monthly.push(...objects);
    else if (looksLikeGoogleTimeline(data) && !single) single = data;
  }
  const chosen = monthly.length ? { timelineObjects: monthly } : single;
  if (!chosen) return null;
  return (await import('./googleTimeline')).importGoogleTimeline(chosen);
}

type Row = Record<string, unknown>;
const s = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());

function placeFrom(text: string): Place | undefined {
  // "Lisbon, Lisboa, Portugal" or "Berlin Area, Germany" or "Remote"
  const parts = text.split(',').map((p) => p.trim()).filter(Boolean);
  if (!parts.length || /^remote$/i.test(text.trim())) return undefined;
  if (parts.length === 1) return { country: parts[0] };
  return { city: parts[0].replace(/\s+(Area|Region|Metropolitan Area)$/i, ''), country: parts[parts.length - 1] };
}

class Builder {
  categories: Category[] = [];
  events: TimelineEvent[] = [];
  warnings: string[] = [];
  constructor(private source: string) {}

  add(input: { title: string; start: unknown; end?: unknown; category: string; notes?: string; place?: Place; url?: string; openEnded?: boolean; tag: string }): void {
    const title = input.title.trim();
    const start = normalizeDate(input.start);
    if (!title) return;
    if (!start) {
      this.warnings.push(`"${title}" has no start date and was left out.`);
      return;
    }
    let end = normalizeDate(input.end, { allowPresent: true });
    if (!end && input.openEnded && !s(input.end)) end = PRESENT;
    const ev: TimelineEvent = { id: uid('e_'), title, type: end && end !== start ? 'range' : 'milestone', start, source: input.tag };
    if (ev.type === 'range') ev.end = end!;
    ev.categoryId = ensureCategory(this.categories, input.category);
    if (input.notes?.trim()) ev.notes = input.notes.trim();
    if (input.place) ev.place = input.place;
    if (input.url && /^https?:\/\//i.test(input.url)) ev.url = input.url;
    this.events.push(ev);
  }

  result(title?: string): ImportResult {
    return { source: this.source, title, categories: this.categories, events: this.events, warnings: this.warnings };
  }
}

// ------------------------------------------------------------------ LinkedIn

/**
 * LinkedIn's "Get a copy of your data" archive: a ZIP of CSV files. Read entirely in the browser.
 * Column names are matched loosely because LinkedIn has changed them over the years.
 */
const LINKEDIN_FILES: Record<string, (rows: Row[], b: Builder) => void> = {
  positions: (rows, b) => {
    for (const r of rows) {
      const company = s(pick(r, 'Company Name', 'Company'));
      const role = s(pick(r, 'Title', 'Position'));
      b.add({
        title: role && company ? `${role} at ${company}` : role || company,
        start: pick(r, 'Started On', 'Start Date'),
        end: pick(r, 'Finished On', 'End Date'),
        openEnded: true,
        category: 'Career',
        notes: s(pick(r, 'Description')),
        place: placeFrom(s(pick(r, 'Location'))),
        tag: 'linkedin',
      });
    }
  },
  education: (rows, b) => {
    for (const r of rows) {
      const school = s(pick(r, 'School Name', 'School'));
      const degree = s(pick(r, 'Degree Name', 'Degree'));
      b.add({
        title: degree && school ? `${degree}, ${school}` : school || degree,
        start: pick(r, 'Start Date', 'Started On'),
        end: pick(r, 'End Date', 'Finished On'),
        category: 'Education',
        notes: [s(pick(r, 'Notes')), s(pick(r, 'Activities'))].filter(Boolean).join('\n'),
        tag: 'linkedin',
      });
    }
  },
  certifications: (rows, b) => {
    for (const r of rows) {
      const name = s(pick(r, 'Name'));
      const by = s(pick(r, 'Authority'));
      b.add({ title: by ? `${name} (${by})` : name, start: pick(r, 'Started On', 'Start Date'), category: 'Education', url: s(pick(r, 'Url')), tag: 'linkedin' });
    }
  },
  projects: (rows, b) => {
    for (const r of rows) {
      b.add({ title: s(pick(r, 'Title', 'Name')), start: pick(r, 'Started On', 'Start Date'), end: pick(r, 'Finished On', 'End Date'), category: 'Projects', notes: s(pick(r, 'Description')), url: s(pick(r, 'Url')), tag: 'linkedin' });
    }
  },
  volunteering: (rows, b) => {
    for (const r of rows) {
      const org = s(pick(r, 'Company Name', 'Organization'));
      const role = s(pick(r, 'Role'));
      b.add({ title: role && org ? `${role} at ${org}` : role || org, start: pick(r, 'Started On', 'Start Date'), end: pick(r, 'Finished On', 'End Date'), category: 'Volunteering', notes: s(pick(r, 'Description')), tag: 'linkedin' });
    }
  },
  honors: (rows, b) => {
    for (const r of rows) b.add({ title: s(pick(r, 'Title')), start: pick(r, 'Issued On', 'Issue Date'), category: 'Awards', notes: s(pick(r, 'Description')), tag: 'linkedin' });
  },
  publications: (rows, b) => {
    for (const r of rows) {
      const publisher = s(pick(r, 'Publisher'));
      b.add({ title: s(pick(r, 'Name', 'Title')), start: pick(r, 'Published On', 'Publication Date'), category: 'Publications', notes: [publisher, s(pick(r, 'Description'))].filter(Boolean).join('\n'), url: s(pick(r, 'Url')), tag: 'linkedin' });
    }
  },
  patents: (rows, b) => {
    for (const r of rows) b.add({ title: s(pick(r, 'Title')), start: pick(r, 'Issued On', 'Filed On'), category: 'Publications', notes: s(pick(r, 'Description')), url: s(pick(r, 'Url')), tag: 'linkedin' });
  },
};

/** Some LinkedIn files start with a few lines of notes before the header row. */
function linkedinRows(text: string, mustHave: RegExp): Row[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const headerAt = lines.findIndex((l) => mustHave.test(l));
  return parseCsv(headerAt > 0 ? lines.slice(headerAt).join('\n') : text);
}

const LINKEDIN_HEADER = /(Company Name|School Name|Started On|Issued On|Published On|Authority)/i;

/** Which LinkedIn file a lone CSV is, judged by its header row. */
function linkedinKind(header: string): string | null {
  const h = header.toLowerCase();
  if (h.includes('company name') && h.includes('title') && h.includes('started on')) return 'positions';
  if (h.includes('school name')) return 'education';
  if (h.includes('authority') && h.includes('started on')) return 'certifications';
  if (h.includes('company name') && h.includes('role')) return 'volunteering';
  if (h.includes('published on')) return 'publications';
  if (h.includes('issued on')) return 'honors';
  if (h.includes('title') && h.includes('started on') && h.includes('finished on')) return 'projects';
  return null;
}

export function importLinkedInZip(bytes: Uint8Array): ImportResult {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => /\.csv$/i.test(f.name) && f.originalSize < 20_000_000 });
  } catch {
    throw new ImportError('That ZIP file could not be opened.');
  }
  const b = new Builder('LinkedIn export');
  let used = 0;
  let name = '';
  for (const [path, data] of Object.entries(files)) {
    const base = path.split('/').pop()!.replace(/\.csv$/i, '').toLowerCase();
    if (base === 'profile') {
      const row = linkedinRows(strFromU8(data), /First Name/i)[0];
      if (row) name = [s(pick(row, 'First Name')), s(pick(row, 'Last Name'))].filter(Boolean).join(' ');
      continue;
    }
    const handler = LINKEDIN_FILES[base];
    if (!handler) continue;
    handler(linkedinRows(strFromU8(data), LINKEDIN_HEADER), b);
    used++;
  }
  if (!used) {
    throw new ImportError('No LinkedIn files were found in that ZIP. It should contain Positions.csv, Education.csv and similar files.');
  }
  if (!b.events.length) throw new ImportError('The LinkedIn files were found, but none of their rows had dates.');
  return b.result(name ? `${name}: career` : undefined);
}

function importLinkedInCsv(text: string, kind: string): ImportResult {
  const b = new Builder('LinkedIn export');
  LINKEDIN_FILES[kind](linkedinRows(text, LINKEDIN_HEADER), b);
  return b.result();
}

// ------------------------------------------------------------------ JSON Resume

function importJsonResume(data: Row): ImportResult {
  const b = new Builder('JSON Resume');
  const list = (key: string): Row[] => (Array.isArray(data[key]) ? (data[key] as Row[]) : []);
  for (const w of list('work')) {
    const company = s(w.name ?? w.company);
    const role = s(w.position);
    b.add({ title: role && company ? `${role} at ${company}` : role || company, start: w.startDate, end: w.endDate, openEnded: true, category: 'Career', notes: s(w.summary), place: placeFrom(s(w.location)), url: s(w.url), tag: 'resume' });
  }
  for (const e of list('education')) {
    const what = [s(e.studyType), s(e.area)].filter(Boolean).join(' ');
    const school = s(e.institution);
    b.add({ title: what && school ? `${what}, ${school}` : school || what, start: e.startDate, end: e.endDate, category: 'Education', url: s(e.url), tag: 'resume' });
  }
  for (const v of list('volunteer')) {
    const org = s(v.organization);
    const role = s(v.position);
    b.add({ title: role && org ? `${role} at ${org}` : role || org, start: v.startDate, end: v.endDate, category: 'Volunteering', notes: s(v.summary), tag: 'resume' });
  }
  for (const p of list('projects')) b.add({ title: s(p.name), start: p.startDate, end: p.endDate, category: 'Projects', notes: s(p.description), url: s(p.url), tag: 'resume' });
  for (const a of list('awards')) b.add({ title: s(a.title), start: a.date, category: 'Awards', notes: [s(a.awarder), s(a.summary)].filter(Boolean).join('\n'), tag: 'resume' });
  for (const c of list('certificates')) b.add({ title: s(c.name), start: c.date, category: 'Education', notes: s(c.issuer), url: s(c.url), tag: 'resume' });
  for (const p of list('publications')) b.add({ title: s(p.name), start: p.releaseDate, category: 'Publications', notes: [s(p.publisher), s(p.summary)].filter(Boolean).join('\n'), url: s(p.url), tag: 'resume' });
  const name = s((data.basics as Row | undefined)?.name);
  return b.result(name ? `${name}: career` : undefined);
}

// ------------------------------------------------------------------ Calendar (.ics)

function icsDate(value: string): { date: string | null; allDay: boolean } {
  const m = /^(\d{4})(\d{2})(\d{2})(T\d{6}Z?)?$/.exec(value.trim());
  if (!m) return { date: normalizeDate(value), allDay: true };
  return { date: `${m[1]}-${m[2]}-${m[3]}`, allDay: !m[4] };
}

export function importIcs(text: string): ImportResult {
  // Long lines are folded: a line that starts with a space continues the one before.
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const b = new Builder('Calendar file');
  let cur: Record<string, string> | null = null;
  let repeating = 0;
  let calName = '';
  const unescape = (v: string) => v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') cur = {};
    else if (line === 'END:VEVENT' && cur) {
      const start = icsDate(cur.DTSTART ?? '');
      const end = icsDate(cur.DTEND ?? '');
      let endDate = end.date;
      // An all-day event's end is the day after its last day.
      if (endDate && end.allDay && start.allDay) {
        const d = new Date(endDate + 'T00:00:00Z');
        d.setUTCDate(d.getUTCDate() - 1);
        endDate = d.toISOString().slice(0, 10);
      }
      if (cur.RRULE) repeating++;
      b.add({
        title: unescape(cur.SUMMARY ?? ''),
        start: start.date,
        end: endDate && endDate !== start.date ? endDate : undefined,
        category: calName || 'Calendar',
        notes: unescape(cur.DESCRIPTION ?? '').slice(0, 600),
        place: cur.LOCATION ? placeFrom(unescape(cur.LOCATION)) : undefined,
        url: cur.URL,
        tag: 'calendar',
      });
      cur = null;
    } else {
      const i = line.indexOf(':');
      if (i < 0) continue;
      const key = line.slice(0, i).split(';')[0].toUpperCase();
      if (cur) {
        if (!(key in cur)) cur[key] = line.slice(i + 1);
      } else if (key === 'X-WR-CALNAME') calName = unescape(line.slice(i + 1)).trim();
    }
  }
  if (!b.events.length) throw new ImportError('No events were found in that calendar file.');
  if (repeating) b.warnings.push(`${repeating} repeating events were added once, on their first date.`);
  return b.result(calName || undefined);
}

// ------------------------------------------------------------------ Plain text

const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
const DATE = `(?:\\d{4}-\\d{1,2}-\\d{1,2}|\\d{4}-\\d{1,2}|\\d{1,2}[/.]\\d{1,2}[/.]\\d{4}|\\d{1,2}/\\d{4}|${MONTH} \\d{1,2},? \\d{4}|\\d{1,2} ${MONTH} \\d{4}|${MONTH} \\d{4}|(?:spring|summer|fall|autumn|winter) \\d{4}|\\d{4})`;
const END = `(?:${DATE}|present|now|today|current|ongoing)`;
const SEP = '\\s*(?:-|–|—|to|until|till|through)\\s*';
const LEADING = new RegExp(`^(${DATE})(?:${SEP}(${END}))?\\s*[:,\\-–—|]?\\s+(.+)$`, 'i');
const TRAILING = new RegExp(`^(.+?)[\\s,:(\\[–—-]+(${DATE})(?:${SEP}(${END}))?[)\\]]?\\.?$`, 'i');

/**
 * Reads plain lines such as "2019 – 2021: Product designer at SoundCloud" or
 * "Moved to Lisbon (Feb 2018)". No AI involved, so it only understands a date
 * at the start or the end of a line.
 */
export function importText(text: string): ImportResult {
  const b = new Builder('Pasted text');
  let missed = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:[-*•·]|\d+[.)])\s+/, '').trim();
    if (!line) continue;
    let m = LEADING.exec(line);
    let title = '';
    let start = '';
    let end: string | undefined;
    if (m) [, start, end, title] = m;
    else if ((m = TRAILING.exec(line))) [, title, start, end] = m;
    if (!m || !normalizeDate(start)) {
      missed++;
      continue;
    }
    b.add({ title: title.replace(/[\s,:;–—-]+$/, ''), start, end, category: 'Imported', tag: 'text' });
  }
  if (!b.events.length) {
    throw new ImportError('No dates were found. Put a date at the start or end of each line, for example "2019 – 2021: Worked at Acme".');
  }
  if (missed) b.warnings.push(`${missed} lines had no date at the start or end and were left out.`);
  return b.result();
}

// ------------------------------------------------------------------ Detection

/** Works out what a piece of text is and imports it. `filename` is a hint, not required. */
export function importAny(text: string, filename = ''): ImportResult {
  const name = filename.toLowerCase();
  const body = text.replace(/^\uFEFF/, '').trim();
  if (!body) throw new ImportError('There is nothing to import.');
  const label = filename ? `"${filename}"` : '';

  if (name.endsWith('.ics') || /^BEGIN:VCALENDAR/i.test(body)) return importIcs(body);

  if (name.endsWith('.json') || /^[[{]/.test(body)) {
    try {
      const data = JSON.parse(body) as unknown;
      if (looksLikeGoogleTimeline(data)) throw new ImportError('This is a Google Maps Timeline file. Choose it as a file on the File tab, so it can be read in full.');
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        const obj = data as Row;
        if (!Array.isArray(obj.events) && (obj.basics || Array.isArray(obj.work) || Array.isArray(obj.education))) return importJsonResume(obj);
      }
      return structuredToImport(data, label ? `JSON file ${label}` : 'JSON');
    } catch (err) {
      if (name.endsWith('.json') || err instanceof ImportError) {
        if (err instanceof ImportError) throw err;
        return importJson(body);
      }
      // Not JSON after all: fall through and try the other formats.
    }
  }

  const firstLine = body.split(/\r?\n/, 1)[0];
  const looksCsv = name.endsWith('.csv') || name.endsWith('.tsv') || /^notes:?\s*$/i.test(firstLine) || (/[,;\t]/.test(firstLine) && /\b(title|name|summary|start|company name|school name)\b/i.test(firstLine) && !/^\s*-?\s*\w+:\s/.test(firstLine));
  if (looksCsv) {
    // A LinkedIn file is known by its header row, which is the first line or follows a short "Notes:" preamble.
    const head = body.split(/\r?\n/, 8);
    const header = /^notes:?/i.test(firstLine) ? (head.find((l) => LINKEDIN_HEADER.test(l)) ?? firstLine) : firstLine;
    const ownFormat = /(^|,)\s*"?title"?\s*(,|$)/i.test(header) && /(^|,)\s*"?start"?\s*(,|$)/i.test(header);
    const kind = ownFormat ? null : linkedinKind(header);
    if (kind) return importLinkedInCsv(body, kind);
    return importCsv(body, label ? `CSV file ${label}` : 'CSV');
  }

  if (name.endsWith('.yaml') || name.endsWith('.yml') || /^(\s*-\s+)?["']?(title|events|format|id|start)["']?\s*:/m.test(body)) {
    return importYaml(body, label ? `YAML file ${label}` : 'YAML');
  }
  return importText(body);
}

/** Reads a dropped or chosen file: a LinkedIn ZIP, or any text format. */
export async function importFile(file: File): Promise<ImportResult> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length > 150_000_000) throw new ImportError('That file is too large to read here.');
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return (await importGoogleZip(bytes)) ?? importLinkedInZip(bytes);
  const text = new TextDecoder('utf-8').decode(bytes);
  if (/\.json$/i.test(file.name) || /^\s*[[{]/.test(text.slice(0, 200))) {
    let data: unknown;
    try {
      data = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
      data = null;
    }
    if (looksLikeGoogleTimeline(data)) return (await import('./googleTimeline')).importGoogleTimeline(data);
  }
  return importAny(text, file.name);
}

export { recordsToImport };
