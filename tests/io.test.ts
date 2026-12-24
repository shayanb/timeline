import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { importToDoc, mergeImport } from '../src/io/common';
import { exportCsv, exportJson, exportYaml, importCsv, importJson, importYaml } from '../src/io/formats';
import { decodeShare, encodeShare, gistIdFrom, parseHash } from '../src/io/share';
import { importAny, importIcs, importLinkedInZip, importText } from '../src/io/sources';
import { sampleDoc } from '../src/data/sample';
import type { TimelineDoc } from '../src/model/types';

const fixture = (name: string) => readFileSync(join(process.cwd(), 'tests/fixtures', name), 'utf8');

/** What matters about a document when comparing before and after a round trip. */
function essence(doc: TimelineDoc) {
  const cat = (id?: string) => doc.categories.find((c) => c.id === id)?.name;
  const title = (id?: string) => doc.events.find((e) => e.id === id)?.title;
  return doc.events
    .map((e) => ({
      title: e.title, type: e.type, start: e.start, end: e.end, category: cat(e.categoryId), parent: title(e.parentId),
      important: !!e.important, city: e.place?.city, country: e.place?.country, notes: e.notes, emoji: e.emoji,
      color: (e.color ?? doc.categories.find((c) => c.id === e.categoryId)?.color ?? '').toLowerCase(),
    }))
    .sort((a, b) => a.title.localeCompare(b.title) || a.start.localeCompare(b.start));
}

describe('files from the old app', () => {
  it('imports data/events.yaml', () => {
    const r = importYaml(fixture('events.yaml'));
    expect(r.warnings).toEqual([]);
    expect(r.events).toHaveLength(37);
    const phd = r.events.find((e) => e.title === 'PhD Program')!;
    expect(phd).toMatchObject({ type: 'range', start: '2021-09-01', end: '2025-06-30', id: 'phd-program' });
    const kids = r.events.filter((e) => e.parentId === 'phd-program').map((e) => e.title).sort();
    expect(kids).toEqual(['Graduation Ceremony', 'PhD Defense', 'Proposal Defense']);
    expect(r.events.find((e) => e.title === 'Got Married')).toMatchObject({ type: 'life', start: '2021-06-25' });
    expect(r.events.find((e) => e.title === 'Got Married')!.end).toBeUndefined();
    expect(r.events.find((e) => e.title === 'Software Engineer at TechCorp')).toMatchObject({ important: true, place: { city: 'San Francisco', country: 'United States' } });
    const names = r.categories.map((c) => c.name);
    expect(names).toContain('Academic');
    expect(names).toContain('Career');
    // The old lane tint (rgba of the lane colour) becomes the lane's colour.
    expect(r.categories.find((c) => c.name === 'Academic')!.color).toBe('#4caf50');
  });

  it('imports data/events.csv, including "null" cells and row hints', () => {
    const r = importCsv(fixture('events.csv'));
    expect(r.warnings).toEqual([]);
    expect(r.events.length).toBeGreaterThan(30);
    const life = r.events.find((e) => e.title === 'Graduated College')!;
    expect(life.type).toBe('life');
    expect(life.end).toBeUndefined();
    expect(life.row).toBeUndefined(); // row was "null"
    const child = r.events.find((e) => e.title === 'Initial Research')!;
    expect(child.parentId).toBe('job-techcorp');
    expect(child.row).toBe(1); // _customRow true
    const auto = r.events.find((e) => e.title === 'Proposal Defense')!;
    expect(auto.row).toBeUndefined(); // _customRow false: the old app chose it, not the person
    expect(r.events.some((e) => e.place?.country === 'null' || e.notes === 'null')).toBe(false);
  });

  it('imports data/example.csv with empty ids', () => {
    const r = importCsv(fixture('example.csv'));
    expect(r.events.length).toBeGreaterThan(5);
    expect(new Set(r.events.map((e) => e.id)).size).toBe(r.events.length);
    expect(r.events.find((e) => e.id === 'job-techcorp')).toBeTruthy();
  });

  it('imports the second YAML shape (events + categories), which the old app could not read', () => {
    const r = importYaml(fixture('lifeevents_boltformat.yaml'));
    expect(r.events.length).toBeGreaterThanOrEqual(14);
    expect(r.categories.map((c) => c.name)).toEqual(['Academic Milestones', 'Professional Development', 'Personal Life', 'Family Events']);
    expect(r.events.find((e) => e.title === 'PhD Journey')).toMatchObject({ type: 'range', start: '2020-09-01', end: '2023-06-15', important: true });
    // Same start and end, no type: a milestone.
    expect(r.events.find((e) => e.title === 'Wedding')).toMatchObject({ type: 'milestone', start: '2022-09-03' });
    expect(r.categories.find((c) => c.name === 'Personal Life')!.color).toBe('#e91e63');
  });

  it('imports data/lifeevents_sample.yaml', () => {
    const r = importYaml(fixture('lifeevents_sample.yaml'));
    expect(r.events.length).toBeGreaterThan(5);
  });

  it('reads the columns the old AI prompt asked for', () => {
    const csv = `title,start,end,type,category,color,isImportant,isParent,parent_id,event_id,location_city,location_country,metadata,row
"Career at Meta",2020-08-01,2024-12-31,range,Career,,True,True,,career_meta_range,Menlo Park,USA,Full-time role,
"Promoted",2022-01-01,2022-01-01,milestone,Career,,True,False,career_meta_range,career_meta_promo1,Menlo Park,USA,Promotion,`;
    const r = importCsv(csv);
    expect(r.events[1].parentId).toBe('career_meta_range');
    expect(r.events[0].important).toBe(true);
    expect(r.events[0].place).toEqual({ city: 'Menlo Park', country: 'USA' });
  });
});

describe('round trips', () => {
  const doc = sampleDoc();
  it('JSON keeps everything', () => {
    expect(essence(importToDoc(importJson(exportJson(doc))))).toEqual(essence(doc));
  });
  it('YAML keeps everything', () => {
    const back = importToDoc(importYaml(exportYaml(doc)));
    expect(essence(back)).toEqual(essence(doc));
    expect(back.birthDate).toBe('1990-04-12');
    expect(back.title).toBe(doc.title);
  });
  it('CSV keeps events, dates, parents, places and colours', () => {
    expect(essence(importToDoc(importCsv(exportCsv(doc))))).toEqual(essence(doc));
  });
  it('old YAML survives import then export then import', () => {
    const first = importToDoc(importYaml(fixture('events.yaml')));
    expect(essence(importToDoc(importYaml(exportYaml(first))))).toEqual(essence(first));
    expect(essence(importToDoc(importCsv(exportCsv(first))))).toEqual(essence(first));
  });
  it('a share link carries the whole timeline', () => {
    const payload = encodeShare(doc);
    expect(payload).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(payload.length).toBeLessThan(4000);
    expect(essence(importToDoc(decodeShare(payload)))).toEqual(essence(doc));
    expect(() => decodeShare(payload.slice(0, 50))).toThrow(/damaged/);
  });
});

describe('merging an import', () => {
  it('skips exact duplicates and keeps parent links', () => {
    const doc = sampleDoc();
    const incoming = importJson(exportJson(doc));
    incoming.events.push({ id: 'new1', title: 'A new thing', type: 'milestone', start: '2024-01-01', parentId: 'studio', categoryId: 'career' });
    const { doc: merged, summary } = mergeImport(doc, incoming);
    expect(summary).toEqual({ added: 1, skipped: doc.events.length });
    expect(merged.events).toHaveLength(doc.events.length + 1);
    expect(merged.events.find((e) => e.title === 'A new thing')!.parentId).toBe('studio');
    expect(merged.categories).toHaveLength(doc.categories.length);
  });
});

describe('smart import', () => {
  it('reads a LinkedIn export ZIP', () => {
    const zip = zipSync({
      'Positions.csv': strToU8(
        'Company Name,Title,Description,Location,Started On,Finished On\n' +
          'Acme Corp,Head of Security,"Led audits, and more",Lisbon Area,Mar 2022,\n' +
          'Globex,Auditor,,"Toronto, Ontario, Canada",Jan 2018,Feb 2022\n',
      ),
      'Education.csv': strToU8('School Name,Start Date,End Date,Notes,Degree Name,Activities\nConcordia University,2015,2020,,PhD,\n'),
      'Certifications.csv': strToU8('Name,Url,Authority,Started On,Finished On,License Number\nOSCP,https://example.org/c,OffSec,Jun 2019,,123\n'),
      'Publications.csv': strToU8('Name,Published On,Description,Publisher,Url\nA paper,"Feb 3, 2021",,FC,\n'),
      'Profile.csv': strToU8('First Name,Last Name,Headline\nSam,Doe,Researcher\n'),
      'Connections.csv': strToU8('Notes:\n"x"\n\nFirst Name,Last Name\nA,B\n'),
    });
    const r = importLinkedInZip(zip);
    expect(r.title).toBe('Sam Doe: career');
    expect(r.events).toHaveLength(5);
    const job = r.events.find((e) => e.title === 'Head of Security at Acme Corp')!;
    expect(job).toMatchObject({ type: 'range', start: '2022-03', end: 'present', notes: 'Led audits, and more' });
    expect(r.events.find((e) => e.title === 'Auditor at Globex')).toMatchObject({ start: '2018-01', end: '2022-02', place: { city: 'Toronto', country: 'Canada' } });
    expect(r.events.find((e) => e.title === 'PhD, Concordia University')).toMatchObject({ start: '2015', end: '2020', type: 'range' });
    expect(r.events.find((e) => e.title === 'OSCP (OffSec)')).toMatchObject({ type: 'milestone', start: '2019-06', url: 'https://example.org/c' });
    expect(r.events.find((e) => e.title === 'A paper')).toMatchObject({ start: '2021-02-03' });
    expect(r.categories.map((c) => c.name).sort()).toEqual(['Career', 'Education', 'Publications']);
  });

  it('recognises a single LinkedIn CSV by its header', () => {
    const r = importAny('Company Name,Title,Description,Location,Started On,Finished On\nAcme,Engineer,,Berlin,2019,2021\n', 'Positions.csv');
    expect(r.source).toBe('LinkedIn export');
    expect(r.events[0]).toMatchObject({ title: 'Engineer at Acme', start: '2019', end: '2021' });
  });

  it('does not mistake an own CSV for LinkedIn because of words in a note', () => {
    const r = importAny('title,start,end,notes\nBook,2020-01,2021-03,"Published on a small press, Started On a whim"\n', 'mine.csv');
    expect(r.source).not.toBe('LinkedIn export');
    expect(r.events[0]).toMatchObject({ title: 'Book', start: '2020-01', end: '2021-03' });
  });

  it('keeps the word null when it is a title', () => {
    const r = importAny('title,start\nnull,2020\n', 'mine.csv');
    expect(r.events.map((e) => e.title)).toEqual(['null']);
  });

  it('reads calendar files', () => {
    const ics = [
      'BEGIN:VCALENDAR', 'X-WR-CALNAME:Trips', 'BEGIN:VEVENT', 'UID:1', 'SUMMARY:Japan\\, autumn', 'DTSTART;VALUE=DATE:20161008', 'DTEND;VALUE=DATE:20161030',
      'LOCATION:Tokyo\\, Japan', 'DESCRIPTION:Line one\\nline two that is long enough to be folded by the calendar', '  app onto a second line', 'END:VEVENT',
      'BEGIN:VEVENT', 'SUMMARY:Dentist', 'DTSTART:20240305T090000Z', 'DTEND:20240305T100000Z', 'RRULE:FREQ=YEARLY', 'END:VEVENT', 'END:VCALENDAR',
    ].join('\r\n');
    const r = importIcs(ics);
    expect(r.events).toHaveLength(2);
    expect(r.events[0]).toMatchObject({ title: 'Japan, autumn', type: 'range', start: '2016-10-08', end: '2016-10-29', place: { city: 'Tokyo', country: 'Japan' } });
    expect(r.events[0].notes).toContain('folded by the calendar app onto');
    expect(r.events[1]).toMatchObject({ title: 'Dentist', type: 'milestone', start: '2024-03-05' });
    expect(r.warnings[0]).toMatch(/repeating/);
    expect(r.categories[0].name).toBe('Trips');
  });

  it('reads JSON Resume', () => {
    const r = importAny(JSON.stringify({ basics: { name: 'Sam Doe' }, work: [{ name: 'Acme', position: 'Engineer', startDate: '2019-03-01', summary: 'Things' }], education: [{ institution: 'MIT', studyType: 'BSc', area: 'CS', startDate: '2011', endDate: '2015' }] }));
    expect(r.source).toBe('JSON Resume');
    expect(r.events.find((e) => e.title === 'Engineer at Acme')).toMatchObject({ start: '2019-03-01', end: 'present' });
    expect(r.events.find((e) => e.title === 'BSc CS, MIT')).toMatchObject({ start: '2011', end: '2015' });
  });

  it('reads plain lines with a date at the start or the end', () => {
    const r = importText(`
- 2014 – 2018: Product designer at SoundCloud
* Feb 2018 - present  Living in Lisbon
2019-06-15 Wedding
Thesis defended (4 June 2014)
Moved to Berlin, Sep 2014
Road trip, 5 Aug 2023 to 27 Aug 2023
just a sentence with no date
`);
    expect(r.events.map((e) => [e.title, e.start, e.end])).toEqual([
      ['Product designer at SoundCloud', '2014', '2018'],
      ['Living in Lisbon', '2018-02', 'present'],
      ['Wedding', '2019-06-15', undefined],
      ['Thesis defended', '2014-06-04', undefined],
      ['Moved to Berlin', '2014-09', undefined],
      ['Road trip', '2023-08-05', '2023-08-27'],
    ]);
    expect(r.warnings[0]).toMatch(/1 lines/);
  });

  it('tells formats apart without a file name', () => {
    expect(importAny(fixture('events.yaml')).events).toHaveLength(37);
    expect(importAny(fixture('events.csv')).events.length).toBeGreaterThan(30);
    expect(importAny(exportJson(sampleDoc())).events).toHaveLength(sampleDoc().events.length);
    expect(importAny('2019: Something happened').source).toBe('Pasted text');
    expect(() => importAny('   ')).toThrow();
  });
});

describe('links', () => {
  it('parses what follows the #', () => {
    expect(parseHash('#d=abc')).toEqual({ kind: 'data', payload: 'abc' });
    expect(parseHash('#gist=0123456789abcdef0123456789abcdef')).toEqual({ kind: 'gist', id: '0123456789abcdef0123456789abcdef' });
    expect(parseHash('#gist=../../etc')).toBeNull();
    expect(parseHash('#url=' + encodeURIComponent('http://insecure.example/x'))).toBeNull();
    expect(parseHash('#places')).toBeNull();
  });
  it('finds gist ids', () => {
    expect(gistIdFrom('https://gist.github.com/someone/0123456789abcdef0123456789abcdef')).toBe('0123456789abcdef0123456789abcdef');
    expect(gistIdFrom('0123456789abcdef0123456789abcdef')).toBe('0123456789abcdef0123456789abcdef');
    expect(gistIdFrom('https://example.com/file.yaml')).toBeNull();
  });
});
