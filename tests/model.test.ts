import { describe, expect, it } from 'vitest';
import { addMonths, dayNumber, dayToISO, endDay, formatDuration, formatRange, normalizeDate, startDay } from '../src/model/dates';
import { repairDoc, spanOf, wouldCycle, emptyDoc } from '../src/model/doc';
import { ensureContrast, contrast, mix, normalizeColor } from '../src/model/colors';

describe('dates', () => {
  it('reads partial dates as the span they cover', () => {
    expect(dayToISO(startDay('2020'))).toBe('2020-01-01');
    expect(dayToISO(endDay('2020'))).toBe('2020-12-31');
    expect(dayToISO(startDay('2020-02'))).toBe('2020-02-01');
    expect(dayToISO(endDay('2020-02'))).toBe('2020-02-29');
    expect(endDay('2021-02') - startDay('2021-02')).toBe(27);
    expect(startDay('2020-03-15')).toBe(endDay('2020-03-15'));
  });

  it('never shifts a date by time zone', () => {
    expect(dayToISO(dayNumber(2021, 1, 1))).toBe('2021-01-01');
    expect(normalizeDate('2020-09-01T00:00:00.000Z')).toBe('2020-09-01');
    expect(normalizeDate(new Date('2019-05-15T00:00:00Z'))).toBe('2019-05-15');
  });

  it('normalizes the shapes found in exports and pasted text', () => {
    expect(normalizeDate('Jan 2020')).toBe('2020-01');
    expect(normalizeDate('September 2015')).toBe('2015-09');
    expect(normalizeDate('January 5, 2021')).toBe('2021-01-05');
    expect(normalizeDate('5 Jan 2021')).toBe('2021-01-05');
    expect(normalizeDate('3rd March 2019')).toBe('2019-03-03');
    expect(normalizeDate('2020/03/15')).toBe('2020-03-15');
    expect(normalizeDate('15.03.2020')).toBe('2020-03-15');
    expect(normalizeDate('03/2020')).toBe('2020-03');
    expect(normalizeDate('13/02/2020')).toBe('2020-02-13');
    expect(normalizeDate('02/13/2020')).toBe('2020-02-13');
    expect(normalizeDate('3/4/2020', { monthFirst: true })).toBe('2020-03-04');
    expect(normalizeDate('2020')).toBe('2020');
    expect(normalizeDate(2020)).toBe('2020');
    expect(normalizeDate('summer 2019')).toBe('2019-06');
    expect(normalizeDate('20200315')).toBe('2020-03-15');
    expect(normalizeDate('present')).toBeNull();
    expect(normalizeDate('Present', { allowPresent: true })).toBe('present');
    expect(normalizeDate('null')).toBeNull();
    expect(normalizeDate('2020-13-01')).toBeNull();
    expect(normalizeDate('2021-02-30')).toBeNull();
    expect(normalizeDate('soon')).toBeNull();
  });

  it('formats ranges and durations', () => {
    expect(formatRange('2020-03', '2021-06')).toBe('Mar 2020 – Jun 2021');
    expect(formatRange('2020-03', '2020-06')).toBe('Mar – Jun 2020');
    expect(formatRange('2020-03-05', '2020-03-09')).toBe('5 – 9 Mar 2020');
    expect(formatRange('2019', 'present')).toBe('2019 – present');
    expect(formatRange('2019-06-15')).toBe('15 Jun 2019');
    expect(formatDuration(1)).toBe('1 day');
    expect(formatDuration(20)).toBe('20 days');
    expect(formatDuration(365 * 3 + 61)).toBe('3 yr 2 mo');
  });

  it('moves dates by months without losing precision', () => {
    expect(addMonths('2020-11', 3)).toBe('2021-02');
    expect(addMonths('2020-01-31', 1)).toBe('2020-02-29');
    expect(addMonths('2020', 12)).toBe('2021');
    expect(addMonths('2020', 3)).toBe('2020-04');
    expect(addMonths('2020-03', -4)).toBe('2019-11');
  });
});

describe('documents', () => {
  it('gives ongoing ranges an end at today', () => {
    const span = spanOf({ id: 'a', title: 'x', type: 'range', start: '2020-01', end: 'present' }, startDay('2024-06-01'));
    expect(span.ongoing).toBe(true);
    expect(dayToISO(span.e)).toBe('2024-06-01');
  });

  it('repairs broken documents instead of failing', () => {
    const doc = emptyDoc();
    doc.categories = [{ id: 'a', name: 'A', color: 'rgba(76, 175, 80, 0.08)' }];
    doc.events = [
      { id: 'x', title: 'Backwards', type: 'range', start: '2021-05', end: '2020-01' },
      { id: 'x', title: 'Same id', type: 'milestone', start: '2020', end: '2021' },
      { id: 'y', title: '', type: 'range', start: '2020' },
      { id: 'z', title: 'No date', type: 'range', start: 'whenever' },
      { id: 'p', title: 'Loop a', type: 'range', start: '2020', parentId: 'q', categoryId: 'gone' },
      { id: 'q', title: 'Loop b', type: 'range', start: '2020', parentId: 'p' },
    ];
    const problems = repairDoc(doc);
    expect(doc.events.map((e) => e.title)).toEqual(['Backwards', 'Same id', 'Loop a', 'Loop b']);
    expect(new Set(doc.events.map((e) => e.id)).size).toBe(4);
    expect(doc.events[0].start).toBe('2020-01');
    expect(doc.events[0].end).toBe('2021-05');
    expect(doc.events[1].end).toBeUndefined();
    expect(doc.events[2].categoryId).toBeUndefined();
    expect(doc.events.filter((e) => e.parentId).length).toBeLessThan(2);
    expect(doc.categories[0].color).toBe('#4caf50');
    expect(problems.length).toBeGreaterThanOrEqual(3);
  });

  it('turns wrong kinds of values into something drawable', () => {
    const doc = emptyDoc() as any;
    doc.title = { not: 'text' };
    doc.categories = [{ id: 7, name: ['x'], color: 'nonsense' }, null, 'cat'];
    doc.events = [
      { id: 1, title: 42, type: 'party', start: 2020, end: { a: 1 }, notes: ['n'], place: 'Lisbon', row: 'second', important: 'yes' },
      null,
      'event',
      { id: 'ok', title: 'Fine\u0000 title', type: 'range', start: '2021-02', place: { city: 3, country: 'Portugal', lat: 'x', lng: 2 } },
    ];
    repairDoc(doc);
    expect(typeof doc.title).toBe('string');
    for (const c of doc.categories) {
      expect(typeof c.id).toBe('string');
      expect(typeof c.name).toBe('string');
      expect(c.color).toMatch(/^#[0-9a-f]{6}$/i);
    }
    for (const e of doc.events) {
      expect(typeof e.id).toBe('string');
      expect(typeof e.title).toBe('string');
      expect(['range', 'milestone', 'life']).toContain(e.type);
      expect(e.start).toMatch(/^\d{4}(-\d{2}){0,2}$/);
      if (e.notes !== undefined) expect(typeof e.notes).toBe('string');
      if (e.place) expect(typeof e.place).toBe('object');
    }
    expect(doc.events.find((e: any) => e.id === 'ok').title).toBe('Fine title');
    // Still drawable.
    expect(() => spanOf(doc.events[0])).not.toThrow();
  });

  it('detects parent loops', () => {
    const events = [
      { id: 'a', title: 'a', type: 'range' as const, start: '2020' },
      { id: 'b', title: 'b', type: 'range' as const, start: '2020', parentId: 'a' },
    ];
    expect(wouldCycle(events, 'a', 'b')).toBe(true);
    expect(wouldCycle(events, 'b', 'a')).toBe(false);
  });
});

describe('colours', () => {
  it('normalizes and mixes', () => {
    expect(normalizeColor('#ABC')).toBe('#aabbcc');
    expect(normalizeColor('nonsense', '#000000')).toBe('#000000');
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
  });
  it('makes text readable on its background', () => {
    for (const c of ['#f2e94e', '#4c7ef3', '#ffffff', '#111111']) {
      expect(contrast(ensureContrast(c, '#ffffff', 4.5), '#ffffff')).toBeGreaterThanOrEqual(4.5);
      expect(contrast(ensureContrast(c, '#1a1a19', 4.5), '#1a1a19')).toBeGreaterThanOrEqual(4.5);
    }
  });
});
