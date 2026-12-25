/**
 * Renders a timeline to PNG without a browser, for visual checks.
 *   npx tsx scripts/render.tsx <out.png> [sample|path to a .yaml or .csv] [width] [light|dark] [fromISO toISO]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { Resvg } from '@resvg/resvg-js';
import { sampleDoc } from '../src/data/sample';
import { importToDoc } from '../src/io/common';
import { importCsv, importYaml } from '../src/io/formats';
import { computeLayout } from '../src/layout/pack';
import { startDay, todayDay } from '../src/model/dates';
import { fitView } from '../src/layout/fit';
import { TimelineExportSvg } from '../src/timeline/TimelineSvg';
import { pictureSubtitle } from '../src/io/pictureText';
import { DARK, LIGHT } from '../src/timeline/theme';

const [out = '/tmp/timeline.png', which = 'sample', widthArg = '1280', themeArg = 'light', fromArg, toArg] = process.argv.slice(2);
const width = Number(widthArg);
const today = todayDay();
const doc =
  which === 'sample'
    ? sampleDoc()
    : importToDoc(which.endsWith('.csv') ? importCsv(readFileSync(which, 'utf8')) : importYaml(readFileSync(which, 'utf8')), which.split('/').pop());

// Without a browser there is no emoji font, so emoji markers are swapped for the plain diamond.
for (const ev of doc.events) delete ev.emoji;
let view: { start: number; pxPerDay: number };
if (fromArg && toArg) {
  const from = startDay(fromArg);
  view = { start: from, pxPerDay: width / (startDay(toArg) - from) };
} else {
  view = fitView(doc, doc.events, width, today);
}
const { start: from, pxPerDay } = view;
const layout = computeLayout({ doc, events: doc.events, pxPerDay, today });
const svg = renderToStaticMarkup(
  <TimelineExportSvg layout={layout} view={{ start: from, pxPerDay, width }} theme={themeArg === 'dark' ? DARK : LIGHT} today={today} birthDate={doc.birthDate} title={doc.title} subtitle={pictureSubtitle(doc.events, { start: from, pxPerDay, width }, today)} description={doc.description} />,
);
writeFileSync(out.replace(/\.png$/, '.svg'), svg);
const png = new Resvg(svg, { fitTo: { mode: 'zoom', value: 2 }, font: { loadSystemFonts: true, defaultFontFamily: 'Inter' } }).render().asPng();
writeFileSync(out, png);
console.log(out, `${width}px`, `rows: ${layout.lanes.map((l) => `${l.name}=${l.rows}`).join(' ')}`, `life rows ${layout.lifeRows}`);
