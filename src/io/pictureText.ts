import { atlasName } from '../insights/geo';
import { formatDay, fromDayNumber } from '../model/dates';
import { spanOf } from '../model/doc';
import type { TimelineEvent } from '../model/types';

/**
 * The line under a picture's title: "1990 – 2026 · 34 events · 9 countries".
 * The years are those of the events that show, not of the empty space around them.
 */
export function pictureSubtitle(events: TimelineEvent[], view: { start: number; pxPerDay: number; width: number }, today: number): string {
  const viewEnd = view.start + view.width / view.pxPerDay;
  let from = Infinity;
  let to = -Infinity;
  let shown = 0;
  const countries = new Set<string>();
  for (const ev of events) {
    const span = spanOf(ev, today);
    if (isNaN(span.s) || span.e < view.start || span.s > viewEnd) continue;
    shown++;
    from = Math.min(from, Math.max(span.s, view.start));
    to = Math.max(to, Math.min(span.e, viewEnd));
    const country = atlasName(ev.place?.country);
    if (country) countries.add(country);
  }
  const parts: string[] = [];
  if (shown) {
    const long = to - from > 3 * 365;
    const label = (day: number) => (long ? String(fromDayNumber(Math.round(day)).y) : formatDay(Math.round(day)).replace(/^\d+ /, ''));
    parts.push(label(from) === label(to) ? label(from) : `${label(from)} – ${label(to)}`);
  }
  parts.push(`${shown} ${shown === 1 ? 'event' : 'events'}`);
  if (countries.size > 1) parts.push(`${countries.size} countries`);
  return parts.join(' · ');
}
