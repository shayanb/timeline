import { dayNumber, fromDayNumber } from '../model/dates';
import { spanOf, NEUTRAL_COLOR } from '../model/doc';
import type { TimelineDoc, TimelineEvent } from '../model/types';
import { atlasName, cityCoords, friendlyName } from './geo';

export interface CategoryShare {
  id: string;
  name: string;
  color: string;
  days: number;
}

export interface CountryStat {
  /** Name as the map data spells it. */
  name: string;
  label: string;
  days: number;
  /** Share of all placed days, 0 to 1. */
  share: number;
  byCategory: CategoryShare[];
}

export interface CityStat {
  name: string;
  country: string;
  days: number;
  /** [longitude, latitude], or null when the city is unknown and has no coordinates of its own. */
  coords: [number, number] | null;
}

export interface PlaceStats {
  from: number;
  to: number;
  /** Days that could be given to a place. */
  placedDays: number;
  countries: CountryStat[];
  cities: CityStat[];
  /** Events with a city the map can't place. */
  unplacedCities: string[];
}

interface Located {
  ev: TimelineEvent;
  s: number;
  /** Exclusive end. */
  e: number;
  country: string;
  city: string;
}

/**
 * Where the time went. Each day is counted once: when periods overlap (a trip while living
 * somewhere), the day goes to the one that started last, which is the more specific one.
 * A milestone or life event with a place claims its own day.
 */
function locate(events: TimelineEvent[], today: number, window?: { from: number; to: number }): { from: number; to: number; inWindow: Located[] } {
  const located: Located[] = [];
  for (const ev of events) {
    const country = atlasName(ev.place?.country);
    if (!country) continue;
    const span = spanOf(ev, today);
    if (isNaN(span.s)) continue;
    located.push({ ev, s: span.s, e: span.e + 1, country, city: (ev.place?.city ?? '').trim() });
  }
  const from = window?.from ?? Math.min(...located.map((l) => l.s), today);
  const to = window?.to ?? Math.max(...located.map((l) => l.e), today);
  const inWindow = located.filter((l) => l.e > from && l.s < to).map((l) => ({ ...l, s: Math.max(l.s, from), e: Math.min(l.e, to) }));
  return { from, to, inWindow };
}

/** Stretches of days [a, b) and the one place each belongs to. */
function sweep(inWindow: Located[]): Array<{ a: number; b: number; winner: Located }> {
  const out: Array<{ a: number; b: number; winner: Located }> = [];
  const bounds = [...new Set(inWindow.flatMap((l) => [l.s, l.e]))].sort((a, b) => a - b);
  for (let i = 0; i < bounds.length - 1; i++) {
    const a = bounds[i];
    const b = bounds[i + 1];
    let winner: Located | null = null;
    for (const l of inWindow) {
      if (l.s <= a && l.e >= b && (!winner || l.s > winner.s || (l.s === winner.s && l.e < winner.e))) winner = l;
    }
    if (winner) out.push({ a, b, winner });
  }
  return out;
}

export function computePlaceStats(doc: TimelineDoc, events: TimelineEvent[], today: number, window?: { from: number; to: number }): PlaceStats {
  const { from, to, inWindow } = locate(events, today, window);

  const countryDays = new Map<string, number>();
  const cityDays = new Map<string, { name: string; country: string; days: number; ev: TimelineEvent }>();
  let placedDays = 0;
  for (const { a, b, winner } of sweep(inWindow)) {
    const days = b - a;
    placedDays += days;
    countryDays.set(winner.country, (countryDays.get(winner.country) ?? 0) + days);
    if (winner.city) {
      const key = `${winner.city.toLowerCase()}|${winner.country}`;
      const cur = cityDays.get(key);
      if (cur) cur.days += days;
      else cityDays.set(key, { name: winner.city, country: winner.country, days, ev: winner.ev });
    }
  }

  // How each country's time splits by category: every event there counts its own days, then the split is scaled to the country's total.
  const catDays = new Map<string, Map<string, number>>();
  for (const l of inWindow) {
    const cat = l.ev.categoryId && doc.categories.some((c) => c.id === l.ev.categoryId) ? l.ev.categoryId : '';
    const m = catDays.get(l.country) ?? catDays.set(l.country, new Map()).get(l.country)!;
    m.set(cat, (m.get(cat) ?? 0) + (l.e - l.s));
  }

  const countries: CountryStat[] = [...countryDays.entries()]
    .map(([name, days]) => {
      const raw = catDays.get(name) ?? new Map<string, number>();
      const total = [...raw.values()].reduce((x, y) => x + y, 0) || 1;
      const byCategory = [...raw.entries()]
        .map(([id, d]) => {
          const cat = doc.categories.find((c) => c.id === id);
          return { id: id || 'other', name: cat?.name ?? 'Other', color: cat?.color ?? NEUTRAL_COLOR, days: (d / total) * days };
        })
        .sort((x, y) => y.days - x.days);
      return { name, label: friendlyName(name), days, share: placedDays ? days / placedDays : 0, byCategory };
    })
    .sort((a, b) => b.days - a.days);

  const unplaced = new Set<string>();
  const cities: CityStat[] = [...cityDays.values()]
    .map((c) => {
      const p = c.ev.place;
      const coords: [number, number] | null = p?.lat !== undefined && p?.lng !== undefined ? [p.lng, p.lat] : cityCoords(c.name, c.country);
      if (!coords) unplaced.add(c.name);
      return { name: c.name, country: c.country, days: c.days, coords };
    })
    .sort((a, b) => b.days - a.days);

  return { from, to, placedDays, countries, cities, unplacedCities: [...unplaced] };
}

export interface YearRow {
  year: number;
  /** Days in this year that fall inside the counted range. */
  daysInRange: number;
  /** Days with a place, most days first. */
  countries: Array<{ name: string; label: string; days: number }>;
  placed: number;
}

/**
 * Days in each country for each calendar year, counted the same way as the totals: one place
 * per day. The numbers are only as exact as the dates behind them: a period that starts in
 * "2019" counts from 1 January.
 */
export function computeYearStats(events: TimelineEvent[], today: number, window?: { from: number; to: number }): YearRow[] {
  const { from, to, inWindow } = locate(events, today, window);
  if (!inWindow.length) return [];
  const years = new Map<number, Map<string, number>>();
  for (const { a, b, winner } of sweep(inWindow)) {
    let at = a;
    while (at < b) {
      const year = fromDayNumber(at).y;
      const end = Math.min(b, dayNumber(year + 1, 1, 1));
      const m = years.get(year) ?? years.set(year, new Map()).get(year)!;
      m.set(winner.country, (m.get(winner.country) ?? 0) + (end - at));
      at = end;
    }
  }
  const first = fromDayNumber(from).y;
  const last = fromDayNumber(to - 1).y;
  const rows: YearRow[] = [];
  for (let year = last; year >= first; year--) {
    const m = years.get(year) ?? new Map<string, number>();
    const countries = [...m.entries()].map(([name, days]) => ({ name, label: friendlyName(name), days })).sort((x, y) => y.days - x.days || x.label.localeCompare(y.label));
    const daysInRange = Math.min(to, dayNumber(year + 1, 1, 1)) - Math.max(from, dayNumber(year, 1, 1));
    rows.push({ year, daysInRange, countries, placed: countries.reduce((n, c) => n + c.days, 0) });
  }
  // Without a chosen range, years before the first and after the last placed day say nothing.
  if (!window) {
    while (rows.length && !rows[0].placed) rows.shift();
    while (rows.length && !rows[rows.length - 1].placed) rows.pop();
  }
  return rows;
}

/** The year table as CSV: one line for each year and country. */
export function yearStatsCsv(rows: YearRow[]): string {
  const quote = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = ['year,country,days'];
  for (const r of [...rows].reverse()) for (const c of r.countries) lines.push(`${r.year},${quote(c.label)},${c.days}`);
  return lines.join('\n') + '\n';
}

export function formatDays(days: number): string {
  const d = Math.round(days);
  if (d < 60) return `${d} ${d === 1 ? 'day' : 'days'}`;
  if (d < 730) return `${Math.round(d / 30.4375)} months`;
  const years = d / 365.25;
  return `${years >= 10 ? Math.round(years) : years.toFixed(1).replace(/\.0$/, '')} years`;
}
