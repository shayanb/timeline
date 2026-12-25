import { renderToStaticMarkup } from 'react-dom/server';
import interUrl from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url';
import { fitView } from '../layout/fit';
import { computeLayout } from '../layout/pack';
import { todayDay } from '../model/dates';
import type { TimelineDoc, TimelineEvent } from '../model/types';
import { TimelineExportSvg, type View } from '../timeline/TimelineSvg';
import type { Theme } from '../timeline/theme';
import { pictureSubtitle } from './pictureText';

export interface PictureOptions {
  doc: TimelineDoc;
  events: TimelineEvent[];
  theme: Theme;
  /** Draw exactly this view, or leave out to fit the whole timeline into `width`. */
  view?: View;
  width?: number;
  withTitle?: boolean;
}

/** The timeline as a standalone SVG document. */
export function timelineSvg(opts: PictureOptions, fontCss = ''): { svg: string; width: number; height: number } {
  const today = todayDay();
  const drawn = opts.view?.width ?? opts.width ?? 1600;
  const view: View = opts.view ?? { ...fitView(opts.doc, opts.events, drawn, today), width: drawn };
  const layout = computeLayout({ doc: opts.doc, events: opts.events, pxPerDay: view.pxPerDay, today });
  let svg = renderToStaticMarkup(
    <TimelineExportSvg
      layout={layout}
      view={view}
      theme={opts.theme}
      today={today}
      birthDate={opts.doc.birthDate}
      title={opts.withTitle === false ? undefined : opts.doc.title}
      subtitle={pictureSubtitle(opts.events, view, today)}
      description={opts.doc.description}
    />,
  );
  const width = Number(/width="([\d.]+)"/.exec(svg)?.[1] ?? drawn);
  const height = Number(/height="([\d.]+)"/.exec(svg)?.[1] ?? 600);
  if (fontCss) svg = svg.replace(/(<svg[^>]*>)/, `$1<style>${fontCss}</style>`);
  return { svg: '<?xml version="1.0" encoding="UTF-8"?>\n' + svg, width, height };
}

let fontCssCache: string | null = null;

/** The app's font as CSS with the file inlined, so a picture looks the same as the screen. */
async function embeddedFont(): Promise<string> {
  if (fontCssCache !== null) return fontCssCache;
  try {
    const buf = new Uint8Array(await (await fetch(interUrl)).arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    fontCssCache = `@font-face{font-family:'Inter Variable';font-style:normal;font-weight:100 900;src:url(data:font/woff2;base64,${btoa(bin)}) format('woff2');}`;
  } catch {
    fontCssCache = '';
  }
  return fontCssCache;
}

export async function timelinePng(opts: PictureOptions, scale = 2): Promise<Blob> {
  const { svg, width, height } = timelineSvg(opts, await embeddedFont());
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('The picture could not be drawn.'));
      img.src = url;
    });
    // Very tall timelines would exceed what a canvas can hold; scale those down.
    // iPhones cap a canvas at about 16 million pixels.
    const maxSide = 12_000;
    const maxArea = 15_000_000;
    const k = Math.min(scale, maxSide / width, maxSide / height, Math.sqrt(maxArea / (width * height)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * k);
    canvas.height = Math.round(height * k);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser cannot draw pictures here.');
    // Safari applies a font embedded in an SVG only from the second draw on, so draw, wait, and draw again.
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    await new Promise((resolve) => setTimeout(resolve, 120));
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The picture could not be saved.'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}
