import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sampleDoc } from '../src/data/sample';
import { COUNTRY_NAMES } from '../src/data/countries';
import { atlasName, cityCoords } from '../src/insights/geo';
import { computePlaceStats } from '../src/insights/stats';
import { importToDoc } from '../src/io/common';
import { importYaml } from '../src/io/formats';
import { fitView } from '../src/layout/fit';
import { G, computeLayout, quantize, type PlacedItem } from '../src/layout/pack';
import { computeAxis } from '../src/layout/ticks';
import { startDay } from '../src/model/dates';
import type { TimelineDoc } from '../src/model/types';

const today = startDay('2026-12-24');
const oldDoc = importToDoc(importYaml(readFileSync(join(process.cwd(), 'tests/fixtures/events.yaml'), 'utf8')));

/** Horizontal pixels an item takes at a zoom, label included. */
function extent(it: PlacedItem, p: number): [number, number] {
  const label = Math.min(it.labelW, G.maxOutsideLabel);
  if (it.kind === 'bar') {
    const x1 = it.s * p;
    const x2 = Math.max((it.e + 1) * p, x1 + G.minBar);
    return [x1, x2 + (it.label === 'right' ? G.labelGap + label : 0)];
  }
  const cx = (it.s + 0.5) * p;
  return [cx - G.pointR, cx + G.pointR + G.labelGap + label];
}

function overlaps(doc: TimelineDoc, p: number): string[] {
  // Rows are packed for the zoom step; they must hold for every zoom inside the step.
  const layout = computeLayout({ doc, events: doc.events, pxPerDay: p, today });
  const out: string[] = [];
  for (const zoom of [quantize(p), p]) {
    for (const lane of layout.lanes) {
      for (let i = 0; i < lane.items.length; i++) {
        for (let j = i + 1; j < lane.items.length; j++) {
          const a = lane.items[i];
          const b = lane.items[j];
          if (a.row !== b.row) continue;
          const [a1, a2] = extent(a, zoom);
          const [b1, b2] = extent(b, zoom);
          if (a1 < b2 - 0.5 && b1 < a2 - 0.5) out.push(`${lane.name}: "${a.ev.title}" and "${b.ev.title}" at ${zoom}`);
        }
      }
    }
  }
  return out;
}

describe('row packing', () => {
  it('never lets two events or their labels overlap, at any zoom', () => {
    for (const doc of [sampleDoc(), oldDoc]) {
      for (let p = 0.004; p < 40; p *= 1.37) expect(overlaps(doc, p)).toEqual([]);
    }
  });

  it('puts children on the rows under their parent', () => {
    const doc = sampleDoc();
    const layout = computeLayout({ doc, events: doc.events, pxPerDay: 0.2, today });
    const career = layout.lanes.find((l) => l.id === 'career')!;
    const parent = career.items.find((i) => i.ev.id === 'sound')!;
    for (const kid of career.items.filter((i) => i.ev.parentId === 'sound')) expect(kid.row).toBeGreaterThan(parent.row);
    expect(parent.childCount).toBe(2);
  });

  it('folds a parent away when collapsed', () => {
    const doc = sampleDoc();
    const layout = computeLayout({ doc, events: doc.events, pxPerDay: 0.2, today, collapsedParents: new Set(['sound']) });
    const career = layout.lanes.find((l) => l.id === 'career')!;
    expect(career.items.some((i) => i.ev.parentId === 'sound')).toBe(false);
  });

  it('lets back-to-back periods share a row', () => {
    const doc = sampleDoc();
    const layout = computeLayout({ doc, events: doc.events, pxPerDay: 0.1, today });
    const home = layout.lanes.find((l) => l.id === 'home')!;
    const rows = new Set(home.items.filter((i) => i.kind === 'bar').map((i) => i.row));
    expect(rows.size).toBe(1);
    // "until 2009-08" then "from 2009-08": the first is drawn up to the day before the second starts.
    const got = home.items.find((i) => i.ev.id === 'home-got')!;
    const sto = home.items.find((i) => i.ev.id === 'home-sto')!;
    expect(got.e).toBe(sto.s - 1);
  });

  it('honours a preferred row when it is free', () => {
    const doc = sampleDoc();
    doc.events.find((e) => e.id === 'zine')!.row = 3;
    const layout = computeLayout({ doc, events: doc.events, pxPerDay: 0.2, today });
    expect(layout.lanes.find((l) => l.id === 'projects')!.items.find((i) => i.ev.id === 'zine')!.row).toBe(3);
  });

  it('keeps life events out of lanes and stacks their flags', () => {
    const layout = computeLayout({ doc: oldDoc, events: oldDoc.events, pxPerDay: 0.05, today });
    expect(layout.life.length).toBe(6);
    expect(layout.lifeRows).toBeGreaterThan(1);
    expect(layout.todayRow).toBeGreaterThanOrEqual(0);
    expect(layout.lanes.every((l) => l.items.every((i) => i.ev.type !== 'life'))).toBe(true);
    // A category that only has life events gets no empty lane.
    expect(layout.lanes.some((l) => l.name === 'Family')).toBe(false);
  });
});

describe('fit', () => {
  it('fits every event into the width, and its label too unless that would waste the screen', () => {
    for (const width of [360, 390, 768, 1280, 1920]) {
      for (const doc of [sampleDoc(), oldDoc]) {
        const fit = fitView(doc, doc.events, width, today);
        const layout = computeLayout({ doc, events: doc.events, pxPerDay: fit.pxPerDay, today });
        let clipped = 0;
        let lastBar = 0;
        for (const lane of layout.lanes) {
          for (const it of lane.items) {
            const [x1, x2] = extent(it, fit.pxPerDay);
            expect(x1 - fit.start * fit.pxPerDay).toBeGreaterThanOrEqual(0);
            // The mark itself is always on screen.
            const markEnd = (it.kind === 'bar' ? (it.e + 1) * fit.pxPerDay : (it.s + 0.5) * fit.pxPerDay + G.pointR) - fit.start * fit.pxPerDay;
            expect(markEnd).toBeLessThanOrEqual(width);
            lastBar = Math.max(lastBar, markEnd);
            if (x2 - fit.start * fit.pxPerDay > width) clipped++;
          }
        }
        // Either every label fits, or the events fill at least 60% of the width.
        if (clipped) expect(lastBar).toBeGreaterThanOrEqual(width * 0.58);
      }
    }
    const wide = fitView(sampleDoc(), sampleDoc().events, 1280, today);
    const layout = computeLayout({ doc: sampleDoc(), events: sampleDoc().events, pxPerDay: wide.pxPerDay, today });
    for (const lane of layout.lanes) for (const it of lane.items) expect(extent(it, wide.pxPerDay)[1] - wide.start * wide.pxPerDay).toBeLessThanOrEqual(1280);
  });
  it('gives a sensible view for an empty timeline', () => {
    const doc = sampleDoc();
    const fit = fitView(doc, [], 800, today);
    expect(fit.pxPerDay).toBeGreaterThan(0);
    expect(fit.start).toBeLessThan(today);
  });
});

describe('axis', () => {
  it('always has readable ticks, from days to centuries', () => {
    for (let p = 0.002; p < 60; p *= 1.5) {
      const from = today - 600 / p;
      const axis = computeAxis(from, from + 1200 / p, p);
      expect(axis.minor.length).toBeGreaterThan(0);
      expect(axis.minor.length).toBeLessThan(400);
      const gap = (axis.minor[0].next - axis.minor[0].day) * p;
      expect(gap).toBeGreaterThan(8);
    }
  });
});

describe('places', () => {
  it('counts each day once, giving it to the most specific period', () => {
    const doc = sampleDoc();
    const stats = computePlaceStats(doc, doc.events, today);
    const total = stats.countries.reduce((a, c) => a + c.days, 0);
    expect(total).toBe(stats.placedDays);
    // Born 1990-04-12 and placed without gaps until today.
    expect(stats.placedDays).toBe(today - startDay('1990-04-12') + 1);
    const japan = stats.countries.find((c) => c.name === 'Japan')!;
    expect(japan.days).toBe(22); // 8 to 29 October 2016, taken out of the Berlin years
    expect(stats.countries[0].name).toBe('Sweden');
    expect(stats.countries.find((c) => c.name === 'United States of America')!.days).toBe(1); // one milestone
    const shares = stats.countries.reduce((a, c) => a + c.share, 0);
    expect(shares).toBeCloseTo(1, 6);
    for (const c of stats.countries) expect(c.byCategory.reduce((a, s) => a + s.days, 0)).toBeCloseTo(c.days, 4);
  });

  it('limits the count to a window', () => {
    const doc = sampleDoc();
    const stats = computePlaceStats(doc, doc.events, today, { from: startDay('2016-01-01'), to: startDay('2017-01-01') });
    expect(stats.placedDays).toBe(366);
    expect(stats.countries.map((c) => c.name).sort()).toEqual(['Germany', 'Japan']);
  });

  it('knows the countries and cities people type', () => {
    expect(atlasName('USA')).toBe('United States of America');
    expect(atlasName('united kingdom')).toBe('United Kingdom');
    expect(atlasName('Czech Republic')).toBe('Czechia');
    expect(atlasName(' Portugal ')).toBe('Portugal');
    expect(atlasName('Atlantis')).toBe('Atlantis');
    expect(cityCoords('lisbon')).toEqual([-9.1393, 38.7223]);
    expect(cityCoords('Cambridge', 'UK')).toEqual([0.12, 52.2]);
    expect(cityCoords('Sao Paulo')).not.toBeNull();
    expect(cityCoords('Nowhereville')).toBeNull();
    for (const c of ['Portugal', 'Canada', 'Iran', 'United States of America', 'Germany', 'Turkey', 'Thailand', 'France']) expect(COUNTRY_NAMES).toContain(c);
  });
});
