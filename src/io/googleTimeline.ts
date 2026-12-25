import { geoBounds, geoContains } from 'd3-geo';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { feature } from 'topojson-client';
import type { Topology } from 'topojson-specification';
import { CITY_COORDS } from '../data/cities';
import { friendlyName } from '../insights/geo';
import { dayNumber, dayToISO } from '../model/dates';
import { uid } from '../model/doc';
import type { TimelineEvent } from '../model/types';
import { ImportError, type ImportResult } from './common';

/**
 * Google Maps Timeline (location history) to stays: "Portugal, 3 January to 11 February".
 *
 * Four shapes of export are read:
 *  - the Maps app's own export, an object with `semanticSegments`
 *  - the same as a bare array of segments (as some phones write it)
 *  - Takeout's Semantic Location History, an object with `timelineObjects`
 *  - Takeout's Records.json, raw points under `locations`
 *
 * Everything happens on the device: the country of each point is found with the map data
 * that ships with the app. That map is coarse, so a place right on a border or a coast can
 * land on the wrong side; the review step shows every stay before anything is added.
 */

type Row = Record<string, unknown>;

interface Sighting {
  /** The local calendar days this covers, as day numbers. */
  from: number;
  to: number;
  minutes: number;
  lat: number;
  lng: number;
}

const isObj = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);

/** "50.05°, 14.34°", "geo:50.05,14.34", or an object with E7 integers. */
function readPoint(v: unknown): [number, number] | null {
  if (typeof v === 'string') {
    const m = /(-?\d+(?:\.\d+)?)\s*°?\s*,\s*(-?\d+(?:\.\d+)?)/.exec(v.replace(/^geo:/i, ''));
    if (!m) return null;
    return valid(Number(m[1]), Number(m[2]));
  }
  if (isObj(v)) {
    if (typeof v.latitudeE7 === 'number' && typeof v.longitudeE7 === 'number') return valid(v.latitudeE7 / 1e7, v.longitudeE7 / 1e7);
    if ('latLng' in v) return readPoint(v.latLng);
    if (typeof v.latitude === 'number' && typeof v.longitude === 'number') return valid(v.latitude, v.longitude);
  }
  return null;
}

function valid(lat: number, lng: number): [number, number] | null {
  // Takeout sometimes stores a wrapped integer for the longitude.
  if (lng > 180) lng -= 4294967296 / 1e7;
  if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return [lat, lng];
}

/** A time as milliseconds and the calendar day it falls on where it was recorded. */
function readTime(v: unknown): { ms: number; day: number } | null {
  if (typeof v === 'number' || (typeof v === 'string' && /^\d{11,}$/.test(v))) {
    const ms = Number(v);
    const d = new Date(ms);
    return isNaN(ms) ? null : { ms, day: dayNumber(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()) };
  }
  if (typeof v !== 'string') return null;
  const ms = Date.parse(v);
  const m = /^(\d{4})-(\d{2})-(\d{2})T/.exec(v);
  if (isNaN(ms) || !m) return null;
  // With an offset in the text, the date written is the local one. With "Z" it is UTC, the best there is.
  return { ms, day: dayNumber(Number(m[1]), Number(m[2]), Number(m[3])) };
}

function sighting(start: unknown, end: unknown, point: unknown): Sighting | null {
  const p = readPoint(point);
  const s = readTime(start);
  if (!p || !s) return null;
  const e = readTime(end) ?? s;
  if (e.ms < s.ms) return null;
  return { from: s.day, to: Math.max(e.day, s.day), minutes: Math.max((e.ms - s.ms) / 60000, 1), lat: p[0], lng: p[1] };
}

function collect(data: unknown): { sightings: Sighting[]; skipped: number } {
  const out: Sighting[] = [];
  let skipped = 0;
  const add = (s: Sighting | null, wasPlace: boolean) => {
    if (s) out.push(s);
    else if (wasPlace) skipped++;
  };
  const segments = Array.isArray(data) ? data : isObj(data) && Array.isArray(data.semanticSegments) ? data.semanticSegments : null;
  if (segments) {
    for (const seg of segments) {
      if (!isObj(seg)) continue;
      if (isObj(seg.visit)) {
        const top = isObj(seg.visit.topCandidate) ? seg.visit.topCandidate : {};
        add(sighting(seg.startTime, seg.endTime, top.placeLocation), true);
      } else if (Array.isArray(seg.timelinePath)) {
        // Points along the way: they show the countries passed through.
        for (const pt of seg.timelinePath) if (isObj(pt)) add(sighting(pt.time ?? seg.startTime, pt.time ?? seg.startTime, pt.point), false);
      }
    }
  } else if (isObj(data) && Array.isArray(data.timelineObjects)) {
    for (const obj of data.timelineObjects) {
      const visit = isObj(obj) && isObj(obj.placeVisit) ? obj.placeVisit : null;
      if (!visit) continue;
      const d = isObj(visit.duration) ? visit.duration : {};
      add(sighting(d.startTimestamp ?? d.startTimestampMs, d.endTimestamp ?? d.endTimestampMs, visit.location), true);
    }
  } else if (isObj(data) && Array.isArray(data.locations)) {
    for (const loc of data.locations) if (isObj(loc)) add(sighting(loc.timestamp ?? loc.timestampMs, loc.timestamp ?? loc.timestampMs, loc), false);
  }
  return { sightings: out, skipped };
}

// ---------------------------------------------------------------- which country is a point in

type CountryFeature = Feature<Geometry, { name: string }>;

async function loadCountries(): Promise<CountryFeature[]> {
  const world = (await import('world-atlas/countries-50m.json')).default as unknown as Topology;
  return (feature(world, world.objects.countries) as unknown as FeatureCollection<Geometry, { name: string }>).features.filter((f) => f.properties?.name && f.properties.name !== 'Antarctica');
}

/** Returns a function from a point to the map's country name, or null at sea. */
export function makeLocator(features: CountryFeature[]): (lat: number, lng: number) => string | null {
  const boxes = features.map((f) => {
    const [[w, s], [e, n]] = geoBounds(f);
    return { f, w, s, e, n };
  });
  type Box = (typeof boxes)[number];
  const inBox = (b: Box, lat: number, lng: number) => lat >= b.s && lat <= b.n && (b.w <= b.e ? lng >= b.w && lng <= b.e : lng >= b.w || lng <= b.e);
  const cache = new Map<string, string | null>();
  let last: Box | null = null;
  const exact = (lat: number, lng: number): string | null => {
    if (last && inBox(last, lat, lng) && geoContains(last.f, [lng, lat])) return last.f.properties.name;
    for (const b of boxes) {
      if (b !== last && inBox(b, lat, lng) && geoContains(b.f, [lng, lat])) {
        last = b;
        return b.f.properties.name;
      }
    }
    return null;
  };
  return (lat, lng) => {
    const key = `${Math.round(lat * 100)}|${Math.round(lng * 100)}`;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    let found = exact(lat, lng);
    // The coarse coastline leaves harbour towns in the water: look a little way around.
    for (const r of [0.05, 0.15, 0.3]) {
      if (found) break;
      for (let k = 0; k < 8 && !found; k++) {
        const a = (k * Math.PI) / 4;
        found = exact(lat + r * Math.sin(a), lng + (r * Math.cos(a)) / Math.max(Math.cos((lat * Math.PI) / 180), 0.2));
      }
    }
    cache.set(key, found);
    return found;
  };
}

const CITIES = Object.entries(CITY_COORDS).map(([key, [lng, lat]]) => ({ name: key.split('|')[0], lat, lng }));
const cityCache = new Map<string, string>();

/** The known city within about 40 km, or ''. */
function nearestCity(lat: number, lng: number): string {
  const key = `${Math.round(lat * 20)}|${Math.round(lng * 20)}`;
  const hit = cityCache.get(key);
  if (hit !== undefined) return hit;
  let best = '';
  let bestKm = 40;
  const kx = 111.32 * Math.cos((lat * Math.PI) / 180);
  for (const c of CITIES) {
    const dy = (c.lat - lat) * 110.57;
    if (Math.abs(dy) > bestKm) continue;
    let dLng = Math.abs(c.lng - lng);
    if (dLng > 180) dLng = 360 - dLng;
    const km = Math.hypot(dy, dLng * kx);
    if (km < bestKm) {
      bestKm = km;
      best = c.name;
    }
  }
  cityCache.set(key, best);
  return best;
}

// ---------------------------------------------------------------- days to stays

/** Days without data between two days in the same country are taken as spent there, up to this many. */
const MAX_GAP = 45;

interface DayPlace {
  country: string;
  city: string;
  lat: number;
  lng: number;
}

export interface Stay {
  from: number;
  to: number;
  country: string;
  city: string;
  lat?: number;
  lng?: number;
}

/** One place for each day (where most of the recorded time was), then runs of days in one country. */
export function buildStays(sightings: Sighting[], locate: (lat: number, lng: number) => string | null): { stays: Stay[]; atSea: number } {
  const days = new Map<number, Map<string, { minutes: number; cities: Map<string, { minutes: number; lat: number; lng: number }> }>>();
  let atSea = 0;
  for (const s of sightings) {
    const country = locate(s.lat, s.lng);
    if (!country) {
      atSea++;
      continue;
    }
    const city = nearestCity(s.lat, s.lng);
    const span = Math.min(s.to - s.from + 1, 400);
    const share = s.minutes / span;
    for (let d = s.from; d < s.from + span; d++) {
      const day = days.get(d) ?? days.set(d, new Map()).get(d)!;
      const c = day.get(country) ?? day.set(country, { minutes: 0, cities: new Map() }).get(country)!;
      c.minutes += share;
      const ct = c.cities.get(city) ?? c.cities.set(city, { minutes: 0, lat: s.lat, lng: s.lng }).get(city)!;
      ct.minutes += share;
    }
  }
  const known: Array<{ day: number } & DayPlace> = [...days.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([day, m]) => {
      const [country, v] = [...m.entries()].sort((a, b) => b[1].minutes - a[1].minutes)[0];
      const [city, at] = [...v.cities.entries()].sort((a, b) => b[1].minutes - a[1].minutes)[0];
      return { day, country, city, lat: at.lat, lng: at.lng };
    });

  const stays: Stay[] = [];
  let run: { from: number; to: number; country: string; cities: Map<string, { days: number; lat: number; lng: number }> } | null = null;
  const close = () => {
    if (!run) return;
    const [city, at] = [...run.cities.entries()].sort((a, b) => b[1].days - a[1].days)[0];
    const counted = [...run.cities.values()].reduce((n, c) => n + c.days, 0);
    // Name the city only when the stay was mostly there.
    const named = city && at.days >= counted / 2;
    stays.push({ from: run.from, to: run.to, country: run.country, city: named ? city : '', ...(named ? { lat: at.lat, lng: at.lng } : {}) });
    run = null;
  };
  for (const k of known) {
    if (run && k.country === run.country && k.day - run.to - 1 <= MAX_GAP) {
      run.to = k.day;
    } else {
      // A day or more without data before a new country: the earlier stay is taken to last until the move, within reason.
      if (run && k.day - run.to - 1 <= MAX_GAP) run.to = k.day - 1;
      close();
      run = { from: k.day, to: k.day, country: k.country, cities: new Map() };
    }
    const c = run.cities.get(k.city) ?? run.cities.set(k.city, { days: 0, lat: k.lat, lng: k.lng }).get(k.city)!;
    c.days++;
  }
  close();
  return { stays, atSea };
}

export const GOOGLE_SOURCE = 'Google Maps Timeline';

export async function importGoogleTimeline(data: unknown): Promise<ImportResult> {
  const { sightings, skipped } = collect(data);
  if (!sightings.length) throw new ImportError('This looks like a Google Maps Timeline file, but no places with a time and a position were found in it.');
  const locate = makeLocator(await loadCountries());
  const { stays, atSea } = buildStays(sightings, locate);
  if (!stays.length) throw new ImportError('None of the places in this file could be matched to a country.');

  const events: TimelineEvent[] = stays.map((s) => {
    const country = friendlyName(s.country);
    return {
      id: uid('e_'),
      title: s.city ? `${s.city}, ${country}` : country,
      type: 'range',
      start: dayToISO(s.from),
      end: dayToISO(s.to),
      categoryId: 'places',
      place: { city: s.city || undefined, country, ...(s.lat !== undefined && s.lng !== undefined ? { lat: Math.round(s.lat * 100) / 100, lng: Math.round(s.lng * 100) / 100 } : {}) },
      source: GOOGLE_SOURCE,
    };
  });
  const countries = new Set(stays.map((s) => s.country)).size;
  const warnings = [
    `${sightings.length.toLocaleString()} recorded places became ${stays.length} stays in ${countries} ${countries === 1 ? 'country' : 'countries'}. Each day goes to the country where most of its recorded time was.`,
    `Days with no recording between two days in the same country count as spent there, up to ${MAX_GAP} days. Longer silences are left empty.`,
    'Countries come from a coarse map, so a place on a border or a coast can land on the wrong side. Check the stays that matter.',
  ];
  if (skipped) warnings.push(`${skipped.toLocaleString()} visits had no usable position or time and were left out.`);
  if (atSea) warnings.push(`${atSea.toLocaleString()} points were at sea or outside every country on the map and were left out.`);
  return { source: GOOGLE_SOURCE, categories: [{ id: 'places', name: 'Places', color: '#0f9d8f' }], events, warnings };
}
