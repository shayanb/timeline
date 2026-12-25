import { CITY_COORDS } from '../data/cities';
import { COUNTRY_NAMES } from '../data/countries';

/** What people type, mapped to the name the map data uses. Keys are lower case. */
const ALIASES: Record<string, string> = {
  'united states': 'United States of America',
  usa: 'United States of America',
  us: 'United States of America',
  'u.s.': 'United States of America',
  'u.s.a.': 'United States of America',
  america: 'United States of America',
  uk: 'United Kingdom',
  'u.k.': 'United Kingdom',
  'great britain': 'United Kingdom',
  britain: 'United Kingdom',
  england: 'United Kingdom',
  scotland: 'United Kingdom',
  wales: 'United Kingdom',
  'northern ireland': 'United Kingdom',
  'czech republic': 'Czechia',
  korea: 'South Korea',
  'republic of korea': 'South Korea',
  'russian federation': 'Russia',
  'türkiye': 'Turkey',
  turkiye: 'Turkey',
  'bosnia and herzegovina': 'Bosnia and Herz.',
  bosnia: 'Bosnia and Herz.',
  'dominican republic': 'Dominican Rep.',
  'democratic republic of the congo': 'Dem. Rep. Congo',
  'dr congo': 'Dem. Rep. Congo',
  drc: 'Dem. Rep. Congo',
  'republic of the congo': 'Congo',
  'central african republic': 'Central African Rep.',
  'south sudan': 'S. Sudan',
  'equatorial guinea': 'Eq. Guinea',
  'western sahara': 'W. Sahara',
  'solomon islands': 'Solomon Is.',
  'falkland islands': 'Falkland Is.',
  'north macedonia': 'Macedonia',
  uae: 'United Arab Emirates',
  emirates: 'United Arab Emirates',
  holland: 'Netherlands',
  'the netherlands': 'Netherlands',
  'ivory coast': "Côte d'Ivoire",
  burma: 'Myanmar',
  'cape verde': 'Cabo Verde',
  'east timor': 'Timor-Leste',
  swaziland: 'eSwatini',
  eswatini: 'eSwatini',
  'french guiana': 'France',
  guyane: 'France',
  'hong kong sar': 'Hong Kong',
  macau: 'Macao',
  'viet nam': 'Vietnam',
  'lao pdr': 'Laos',
  'islamic republic of iran': 'Iran',
  persia: 'Iran',
  'syrian arab republic': 'Syria',
};

/** Friendlier spellings to suggest in forms, for names the map data abbreviates. */
const FRIENDLY: Record<string, string> = {
  'United States of America': 'United States',
  'Bosnia and Herz.': 'Bosnia and Herzegovina',
  'Dominican Rep.': 'Dominican Republic',
  'Dem. Rep. Congo': 'DR Congo',
  'Central African Rep.': 'Central African Republic',
  'S. Sudan': 'South Sudan',
  'Eq. Guinea': 'Equatorial Guinea',
  'W. Sahara': 'Western Sahara',
  'Solomon Is.': 'Solomon Islands',
  'Falkland Is.': 'Falkland Islands',
  Macedonia: 'North Macedonia',
  eSwatini: 'Eswatini',
};

const BY_LOWER = new Map(COUNTRY_NAMES.map((n) => [n.toLowerCase(), n]));

/** The map's name for a country as typed, or the trimmed input when it is not recognised. */
export function atlasName(country: string | undefined | null): string {
  const raw = (country ?? '').trim();
  if (!raw) return '';
  const key = raw.toLowerCase();
  return ALIASES[key] ?? BY_LOWER.get(key) ?? raw;
}

/** Name to show for a map country. */
export function friendlyName(atlas: string): string {
  return FRIENDLY[atlas] ?? atlas;
}

/** Names offered while typing a country. */
export const COUNTRY_SUGGESTIONS: string[] = COUNTRY_NAMES.filter((n) => !/\bIs\.|\bI\.|Lands|Antarct|Terr\./.test(n))
  .map(friendlyName)
  .sort((a, b) => a.localeCompare(b));

const CITY_LOWER = new Map(Object.entries(CITY_COORDS).map(([k, v]) => [k.toLowerCase(), v]));
const strip = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const CITY_PLAIN = new Map(Object.entries(CITY_COORDS).map(([k, v]) => [strip(k), v]));

/** [longitude, latitude] for a known city, or null. */
export function cityCoords(city: string | undefined, country?: string): [number, number] | null {
  if (!city) return null;
  const c = city.trim();
  const atlas = atlasName(country);
  return (
    (atlas ? CITY_LOWER.get(`${c}|${atlas}`.toLowerCase()) : undefined) ??
    CITY_LOWER.get(c.toLowerCase()) ??
    CITY_PLAIN.get(strip(c)) ??
    null
  );
}
