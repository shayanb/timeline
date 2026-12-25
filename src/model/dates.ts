import { PRESENT, type DateStr } from './types';

/**
 * All date maths runs on "day numbers": whole days since 1970-01-01, counted in UTC.
 * A date string never becomes a local-time Date, so an event can't slip a day.
 */
const MS_DAY = 86_400_000;

export const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export type Precision = 'year' | 'month' | 'day';
export interface Partial {
  y: number;
  m?: number; // 1-12
  d?: number; // 1-31
  precision: Precision;
}

export function dayNumber(y: number, m: number, d: number): number {
  const date = new Date(Date.UTC(2000, m - 1, d));
  date.setUTCFullYear(y); // Date.UTC alone reads years 0 to 99 as 1900 to 1999
  // Setting the year can roll 29 February over to March in a non-leap year; callers validate days first.
  return Math.round(date.getTime() / MS_DAY);
}

export function fromDayNumber(n: number): { y: number; m: number; d: number } {
  const dt = new Date(n * MS_DAY);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

export function daysInMonth(y: number, m: number): number {
  if (m === 2) return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28;
  return [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export function dayToISO(n: number): DateStr {
  const { y, m, d } = fromDayNumber(Math.floor(n));
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

/** Today's date where the person is, as a day number. */
export function todayDay(now: Date = new Date()): number {
  return dayNumber(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function parsePartial(s: DateStr | undefined | null): Partial | null {
  if (!s) return null;
  const m = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?$/.exec(s.trim());
  if (!m) return null;
  const y = Number(m[1]);
  if (m[2] === undefined) return { y, precision: 'year' };
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return null;
  if (m[3] === undefined) return { y, m: mo, precision: 'month' };
  const d = Number(m[3]);
  if (d < 1 || d > daysInMonth(y, mo)) return null;
  return { y, m: mo, d, precision: 'day' };
}

export function isValidDate(s: DateStr | undefined | null): boolean {
  return parsePartial(s) !== null;
}

/** First day a date string covers. */
export function startDay(s: DateStr, today = todayDay()): number {
  if (s === PRESENT) return today;
  const p = parsePartial(s);
  if (!p) return NaN;
  return dayNumber(p.y, p.m ?? 1, p.d ?? 1);
}

/** Last day a date string covers. "2020" ends on 31 December 2020. */
export function endDay(s: DateStr, today = todayDay()): number {
  if (s === PRESENT) return today;
  const p = parsePartial(s);
  if (!p) return NaN;
  if (p.precision === 'year') return dayNumber(p.y, 12, 31);
  if (p.precision === 'month') return dayNumber(p.y, p.m!, daysInMonth(p.y, p.m!));
  return dayNumber(p.y, p.m!, p.d!);
}

export function precisionOf(s: DateStr): Precision {
  return parsePartial(s)?.precision ?? 'day';
}

/** Writes a day number back at the precision the original string had. */
export function dayToPrecision(n: number, precision: Precision): DateStr {
  const iso = dayToISO(n);
  if (precision === 'year') return iso.slice(0, 4);
  if (precision === 'month') return iso.slice(0, 7);
  return iso;
}

export function formatDate(s: DateStr | undefined, opts: { long?: boolean } = {}): string {
  if (!s) return '';
  if (s === PRESENT) return 'present';
  const p = parsePartial(s);
  if (!p) return s;
  const names = opts.long ? MONTHS_LONG : MONTHS_SHORT;
  if (p.precision === 'year') return String(p.y);
  if (p.precision === 'month') return `${names[p.m! - 1]} ${p.y}`;
  return `${p.d} ${names[p.m! - 1]} ${p.y}`;
}

export function formatDay(n: number): string {
  return formatDate(dayToISO(n));
}

export function formatRange(start: DateStr, end?: DateStr): string {
  if (!end || end === start) return formatDate(start);
  const a = parsePartial(start);
  const b = end === PRESENT ? null : parsePartial(end);
  if (a && b && a.y === b.y) {
    if (a.precision === 'month' && b.precision === 'month') {
      return `${MONTHS_SHORT[a.m! - 1]} – ${MONTHS_SHORT[b.m! - 1]} ${a.y}`;
    }
    if (a.precision === 'day' && b.precision === 'day') {
      if (a.m === b.m) return `${a.d} – ${b.d} ${MONTHS_SHORT[a.m! - 1]} ${a.y}`;
      return `${a.d} ${MONTHS_SHORT[a.m! - 1]} – ${b.d} ${MONTHS_SHORT[b.m! - 1]} ${a.y}`;
    }
  }
  return `${formatDate(start)} – ${formatDate(end)}`;
}

/** "3 yr 2 mo", "5 mo", "12 days". Counts both end days. */
export function formatDuration(days: number): string {
  if (!isFinite(days) || days < 0) return '';
  if (days <= 1) return '1 day';
  if (days < 45) return `${Math.round(days)} days`;
  const months = Math.round(days / 30.4375);
  if (months < 12) return `${months} mo`;
  const y = Math.floor(months / 12);
  const mo = months % 12;
  return mo ? `${y} yr ${mo} mo` : `${y} yr`;
}

const MONTH_LOOKUP: Record<string, number> = {};
MONTHS_LONG.forEach((name, i) => {
  MONTH_LOOKUP[name.toLowerCase()] = i + 1;
  MONTH_LOOKUP[name.slice(0, 3).toLowerCase()] = i + 1;
});
MONTH_LOOKUP['sept'] = 9;

const SEASONS: Record<string, number> = { spring: 3, summer: 6, fall: 9, autumn: 9, winter: 12 };

/**
 * Reads the date shapes that turn up in exports and pasted text and returns a DateStr, or null.
 * Handles ISO dates and date-times, "Jan 2020", "January 5, 2021", "5 Jan 2021",
 * "2020/03/15", "03/2020", "15.03.2020", a bare year, "present"/"now"/"current", and Date objects.
 * A day/month order that can't be told apart ("03/04/2020") is read as day first unless `monthFirst` is set.
 */
export function normalizeDate(input: unknown, opts: { monthFirst?: boolean; allowPresent?: boolean } = {}): DateStr | null {
  if (input === null || input === undefined) return null;
  if (input instanceof Date) {
    if (isNaN(input.getTime())) return null;
    return dayToISO(Math.floor(input.getTime() / MS_DAY));
  }
  if (typeof input === 'number') {
    if (Number.isInteger(input) && input >= 1000 && input <= 9999) return String(input);
    return null;
  }
  let s = String(input).trim();
  if (!s || /^(null|undefined|n\/a|none|-|–|—)$/i.test(s)) return null;
  if (/^(present|now|current|currently|ongoing|today|to date)$/i.test(s)) return opts.allowPresent ? PRESENT : null;

  // ISO date or date-time. A time part is dropped; "…T00:00:00.000Z" keeps its calendar date.
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s);
  if (m) return check(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{4})-(\d{1,2})$/.exec(s);
  if (m) return check(Number(m[1]), Number(m[2]));
  m = /^(\d{4})$/.exec(s);
  if (m) return check(Number(m[1]));
  // 20200315
  m = /^(\d{4})(\d{2})(\d{2})(?:T.*)?$/.exec(s);
  if (m) return check(Number(m[1]), Number(m[2]), Number(m[3]));

  s = s.replace(/(\d)(st|nd|rd|th)\b/gi, '$1').replace(/,/g, ' ').replace(/\s+/g, ' ').trim();

  // 2020/03/15 or 2020.03.15
  m = /^(\d{4})[/.](\d{1,2})(?:[/.](\d{1,2}))?$/.exec(s);
  if (m) return check(Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : undefined);
  // 15/03/2020, 15.03.2020, 3/15/2020
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) {
    let a = Number(m[1]);
    let b = Number(m[2]);
    if (opts.monthFirst || (b > 12 && a <= 12)) [a, b] = [b, a];
    return check(Number(m[3]), b, a);
  }
  // 03/2020
  m = /^(\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) return check(Number(m[2]), Number(m[1]));
  // Jan 2020, January 2020
  m = /^([A-Za-z]{3,9})\.? (\d{4})$/.exec(s);
  if (m) {
    const key = m[1].toLowerCase();
    if (MONTH_LOOKUP[key]) return check(Number(m[2]), MONTH_LOOKUP[key]);
    if (SEASONS[key]) return check(Number(m[2]), SEASONS[key]);
  }
  // January 5 2021
  m = /^([A-Za-z]{3,9})\.? (\d{1,2}) (\d{4})$/.exec(s);
  if (m && MONTH_LOOKUP[m[1].toLowerCase()]) return check(Number(m[3]), MONTH_LOOKUP[m[1].toLowerCase()], Number(m[2]));
  // 5 January 2021
  m = /^(\d{1,2}) ([A-Za-z]{3,9})\.? (\d{4})$/.exec(s);
  if (m && MONTH_LOOKUP[m[2].toLowerCase()]) return check(Number(m[3]), MONTH_LOOKUP[m[2].toLowerCase()], Number(m[1]));
  // 2021 January
  m = /^(\d{4}) ([A-Za-z]{3,9})$/.exec(s);
  if (m && MONTH_LOOKUP[m[2].toLowerCase()]) return check(Number(m[1]), MONTH_LOOKUP[m[2].toLowerCase()]);

  return null;

  function check(y: number, mo?: number, d?: number): DateStr | null {
    if (y < 1 || y > 9999) return null;
    if (mo === undefined) return pad(y, 4);
    if (mo < 1 || mo > 12) return null;
    if (d === undefined) return `${pad(y, 4)}-${pad(mo)}`;
    if (d < 1 || d > daysInMonth(y, mo)) return null;
    return `${pad(y, 4)}-${pad(mo)}-${pad(d)}`;
  }
}

/** Years between two day numbers, for the age ruler. */
export function yearsBetween(fromDay: number, toDay: number): number {
  const a = fromDayNumber(fromDay);
  const b = fromDayNumber(toDay);
  let years = b.y - a.y;
  if (b.m < a.m || (b.m === a.m && b.d < a.d)) years -= 1;
  return years;
}

/** Moves a date string by whole months, keeping its precision where it can. */
export function addMonths(s: DateStr, n: number): DateStr {
  const p = parsePartial(s);
  if (!p || n === 0) return s;
  if (p.precision === 'year' && n % 12 === 0) return pad(p.y + n / 12, 4);
  const total = p.y * 12 + ((p.m ?? 1) - 1) + n;
  const y = Math.floor(total / 12);
  const m = (((total % 12) + 12) % 12) + 1;
  if (p.precision !== 'day') return `${pad(y, 4)}-${pad(m)}`;
  return `${pad(y, 4)}-${pad(m)}-${pad(Math.min(p.d!, daysInMonth(y, m)))}`;
}

/** Moves a date string by days. The result is a full date. */
export function addDays(s: DateStr, n: number, edge: 'start' | 'end' = 'start'): DateStr {
  const base = edge === 'start' ? startDay(s) : endDay(s);
  return dayToISO(base + n);
}
