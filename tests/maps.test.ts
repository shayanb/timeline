import { zipSync, strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { sampleDoc } from '../src/data/sample';
import { computeYearStats, yearStatsCsv } from '../src/insights/stats';
import { ImportError } from '../src/io/common';
import { importGoogleTimeline } from '../src/io/googleTimeline';
import { pictureSubtitle } from '../src/io/pictureText';
import { importAny, importFile, looksLikeGoogleTimeline } from '../src/io/sources';
import { startDay } from '../src/model/dates';
import type { TimelineEvent } from '../src/model/types';

const today = startDay('2026-12-24');

describe('days per country by year', () => {
  const events: TimelineEvent[] = [
    { id: 'home', title: 'Lisbon', type: 'range', start: '2019', end: '2021', place: { city: 'Lisbon', country: 'Portugal' } },
    { id: 'trip', title: 'Japan', type: 'range', start: '2020-03-01', end: '2020-03-10', place: { country: 'Japan' } },
    { id: 'talk', title: 'Talk', type: 'milestone', start: '2021-06-05', place: { country: 'USA' } },
    { id: 'none', title: 'No place', type: 'range', start: '2018', end: '2022' },
  ];

  it('gives each day to one country and splits at the new year', () => {
    const rows = computeYearStats(events, today);
    expect(rows.map((r) => r.year)).toEqual([2021, 2020, 2019]);
    const y2020 = rows[1];
    expect(y2020.countries).toEqual([
      { name: 'Portugal', label: 'Portugal', days: 356 },
      { name: 'Japan', label: 'Japan', days: 10 },
    ]);
    expect(y2020.placed).toBe(366);
    expect(rows[0].countries.find((c) => c.name === 'United States of America')?.days).toBe(1);
    expect(rows[0].countries.find((c) => c.name === 'Portugal')?.days).toBe(364);
    expect(rows[2].countries).toEqual([{ name: 'Portugal', label: 'Portugal', days: 365 }]);
  });

  it('adds up to the same total as the map, and exports as CSV', () => {
    const doc = sampleDoc();
    const rows = computeYearStats(doc.events, today);
    const total = rows.reduce((n, r) => n + r.placed, 0);
    expect(total).toBe(today - startDay('1990-04-12') + 1);
    const csv = yearStatsCsv(rows).trim().split('\n');
    expect(csv[0]).toBe('year,country,days');
    expect(csv[1]).toMatch(/^1990,Sweden,\d+$/);
  });

  it('respects a window', () => {
    const rows = computeYearStats(events, today, { from: startDay('2020-01-01'), to: startDay('2020-07-01') });
    expect(rows).toHaveLength(1);
    expect(rows[0].daysInRange).toBe(182);
    expect(rows[0].placed).toBe(182);
  });
});

describe('the line under a picture title', () => {
  it('names the years of the events, the count and the countries', () => {
    const doc = sampleDoc();
    const text = pictureSubtitle(doc.events, { start: startDay('1989-01-01'), pxPerDay: 0.1, width: 1400 }, today);
    expect(text).toMatch(/^1990 – 2026 · 34 events · \d+ countries$/);
    const one = pictureSubtitle(doc.events.slice(0, 1), { start: startDay('1989-01-01'), pxPerDay: 0.1, width: 1400 }, today);
    expect(one).toContain('1 event');
  });
});

describe('Google Maps Timeline', () => {
  const lisbon = '38.7223°, -9.1393°';
  const tokyo = '35.6762°, 139.6503°';
  const visit = (start: string, end: string, latLng: string) => ({ startTime: start, endTime: end, visit: { topCandidate: { placeLocation: { latLng } } } });

  it('turns the Maps app export into stays by country', async () => {
    const data = {
      semanticSegments: [
        visit('2024-03-01T09:00:00.000+00:00', '2024-03-01T18:00:00.000+00:00', lisbon),
        visit('2024-03-04T09:00:00.000+00:00', '2024-03-04T18:00:00.000+00:00', lisbon),
        { startTime: '2024-03-05T08:00:00.000+00:00', endTime: '2024-03-05T09:00:00.000+00:00', activity: { topCandidate: { type: 'FLYING' } } },
        visit('2024-03-06T10:00:00.000+09:00', '2024-03-12T20:00:00.000+09:00', tokyo),
        visit('2024-03-14T09:00:00.000+00:00', '2024-03-20T18:00:00.000+00:00', lisbon),
        visit('2024-03-15T09:00:00.000+00:00', 'not a time', lisbon),
        { startTime: '2024-03-16T09:00:00.000+00:00', endTime: '2024-03-16T10:00:00.000+00:00', visit: { topCandidate: {} } },
      ],
      rawSignals: [],
    };
    expect(looksLikeGoogleTimeline(data)).toBe(true);
    const r = await importGoogleTimeline(data);
    expect(r.source).toBe('Google Maps Timeline');
    expect(r.events.map((e) => [e.title, e.start, e.end])).toEqual([
      ['Lisbon, Portugal', '2024-03-01', '2024-03-05'],
      ['Tokyo, Japan', '2024-03-06', '2024-03-13'],
      ['Lisbon, Portugal', '2024-03-14', '2024-03-20'],
    ]);
    expect(r.events[0].place).toMatchObject({ city: 'Lisbon', country: 'Portugal' });
    expect(r.categories[0].name).toBe('Places');
    expect(r.warnings.join(' ')).toContain('1 visits had no usable position');
  });

  it('reads the bare array some phones write, with geo: positions', async () => {
    const data = [
      { startTime: '2023-07-01T10:00:00.000+02:00', endTime: '2023-07-03T10:00:00.000+02:00', visit: { topCandidate: { placeLocation: 'geo:52.5200,13.4050' } } },
      { startTime: '2023-07-04T10:00:00.000+02:00', endTime: '2023-07-04T12:00:00.000+02:00', timelinePath: [{ point: 'geo:48.8566,2.3522', durationMinutesOffsetFromStartTime: '10' }] },
    ];
    const r = await importGoogleTimeline(data);
    expect(r.events.map((e) => e.place?.country)).toEqual(['Germany', 'France']);
    expect(r.events[0]).toMatchObject({ start: '2023-07-01', end: '2023-07-03', title: 'Berlin, Germany' });
  });

  it('reads Takeout: monthly files in a ZIP, and the raw points file', async () => {
    const month = (lat: number, lng: number, start: string, end: string) => ({
      timelineObjects: [{ placeVisit: { location: { latitudeE7: Math.round(lat * 1e7), longitudeE7: Math.round(lng * 1e7) }, duration: { startTimestamp: start, endTimestamp: end } } }, { activitySegment: {} }],
    });
    const zip = zipSync({
      'Takeout/Location History/Semantic Location History/2022/2022_JANUARY.json': strToU8(JSON.stringify(month(43.6532, -79.3832, '2022-01-10T15:00:00Z', '2022-01-12T15:00:00Z'))),
      'Takeout/Location History/Semantic Location History/2022/2022_FEBRUARY.json': strToU8(JSON.stringify(month(38.7223, -9.1393, '2022-02-02T15:00:00Z', '2022-02-03T15:00:00Z'))),
      'Takeout/archive_browser.html': strToU8('<html></html>'),
    });
    const r = await importFile(new File([zip], 'takeout.zip'));
    expect(r.events.map((e) => [e.place?.country, e.start, e.end])).toEqual([
      ['Canada', '2022-01-10', '2022-02-01'],
      ['Portugal', '2022-02-02', '2022-02-03'],
    ]);

    const records = { locations: [{ latitudeE7: 356762000, longitudeE7: 1396503000, timestamp: '2021-05-05T03:00:00Z' }, { latitudeE7: 356762000, longitudeE7: 1396503000, timestampMs: String(Date.UTC(2021, 4, 7, 3)) }] };
    const raw = await importFile(new File([JSON.stringify(records)], 'Records.json'));
    expect(raw.events).toHaveLength(1);
    expect(raw.events[0]).toMatchObject({ start: '2021-05-05', end: '2021-05-07' });
    expect(raw.events[0].place?.country).toBe('Japan');
  });

  it('leaves long silences empty and asks for the file when pasted', async () => {
    const r = await importGoogleTimeline({
      semanticSegments: [visit('2020-01-01T09:00:00Z', '2020-01-02T09:00:00Z', lisbon), visit('2020-09-01T09:00:00Z', '2020-09-02T09:00:00Z', lisbon)],
    });
    expect(r.events.map((e) => [e.start, e.end])).toEqual([
      ['2020-01-01', '2020-01-02'],
      ['2020-09-01', '2020-09-02'],
    ]);
    expect(() => importAny(JSON.stringify({ semanticSegments: [] }))).toThrow(ImportError);
    await expect(importGoogleTimeline({ semanticSegments: [] })).rejects.toThrow(ImportError);
    // An ordinary timeline file is not mistaken for one.
    expect(looksLikeGoogleTimeline({ format: 'timeline', events: [] })).toBe(false);
  });
});
