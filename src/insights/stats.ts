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
export function computePlaceStats(doc: TimelineDoc, events: TimelineEvent[], today: number, window?: { from: number; to: number }): PlaceStats {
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

  const countryDays = new Map<string, number>();
  const cityDays = new Map<string, { name: string; country: string; days: number; ev: TimelineEvent }>();
  const bounds = [...new Set(inWindow.flatMap((l) => [l.s, l.e]))].sort((a, b) => a - b);
  let placedDays = 0;
  for (let i = 0; i < bounds.length - 1; i++) {
    const a = bounds[i];
    const b = bounds[i + 1];
    let winner: Located | null = null;
    for (const l of inWindow) {
      if (l.s <= a && l.e >= b && (!winner || l.s > winner.s || (l.s === winner.s && l.e < winner.e))) winner = l;
    }
    if (!winner) continue;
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

export function formatDays(days: number): string {
  const d = Math.round(days);
  if (d < 60) return `${d} ${d === 1 ? 'day' : 'days'}`;
  if (d < 730) return `${Math.round(d / 30.4375)} months`;
  const years = d / 365.25;
  return `${years >= 10 ? Math.round(years) : years.toFixed(1).replace(/\.0$/, '')} years`;
}
