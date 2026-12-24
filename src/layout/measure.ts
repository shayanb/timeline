/**
 * Text width in pixels. Uses a canvas in the browser and a per-character estimate elsewhere
 * (tests, server-side export), tuned for Inter.
 */
let ctx: CanvasRenderingContext2D | null | undefined;
const cache = new Map<string, number>();

export const FONT_STACK = `'Inter Variable', Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif`;

function estimate(text: string, size: number, weight: number): number {
  let w = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (code > 0x2e7f) w += 1.0; // CJK and emoji
    else if ('ilI.,:;|!\'j'.includes(ch)) w += 0.3;
    else if ('ftr-() []'.includes(ch)) w += 0.38;
    else if ('mwMW@%'.includes(ch)) w += 0.88;
    else if (ch >= 'A' && ch <= 'Z') w += 0.68;
    else if (ch >= '0' && ch <= '9') w += 0.62;
    else w += 0.57;
  }
  return w * size * (weight >= 600 ? 1.05 : 1);
}

export function measureText(text: string, size = 12, weight = 500): number {
  const key = `${size}|${weight}|${text}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  let width: number;
  if (ctx === undefined) {
    ctx = null;
    try {
      // jsdom has no canvas; it is detected by name so the test log stays clean.
      const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
      if (typeof document !== 'undefined' && !isJsdom) ctx = document.createElement('canvas').getContext('2d');
    } catch {
      ctx = null;
    }
  }
  if (ctx) {
    ctx.font = `${weight} ${size}px ${FONT_STACK}`;
    width = ctx.measureText(text).width;
  } else {
    width = estimate(text, size, weight);
  }
  if (cache.size > 5000) cache.clear();
  cache.set(key, width);
  return width;
}

/** Call when web fonts finish loading: widths measured with the fallback font are stale. */
export function clearMeasureCache(): void {
  cache.clear();
}

/** Shortens text with an ellipsis so it fits `maxWidth`. Returns '' when not even two characters fit. */
export function fitText(text: string, maxWidth: number, size = 12, weight = 500): string {
  if (maxWidth <= 0) return '';
  if (measureText(text, size, weight) <= maxWidth) return text;
  const chars = Array.from(text);
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    const candidate = chars.slice(0, mid).join('').trimEnd() + '…';
    if (measureText(candidate, size, weight) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  if (lo < 2) return '';
  return chars.slice(0, lo).join('').trimEnd() + '…';
}
