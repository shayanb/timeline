/** Colour helpers. Everything works on #rrggbb; other CSS colours are converted on the way in. */

export const PALETTE = [
  '#4c7ef3', // blue
  '#1fa596', // teal
  '#e0962a', // amber
  '#e05a7b', // rose
  '#8b6cf0', // violet
  '#4fa65b', // green
  '#ec7a3c', // orange
  '#2ea7d6', // sky
  '#d766b5', // pink
  '#8da83a', // olive
  '#db5a4a', // red
  '#6b7a90', // slate
];

export interface RGB { r: number; g: number; b: number }

export function parseColor(input: string | undefined | null): RGB | null {
  if (!input) return null;
  const s = input.trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(s);
  if (m) {
    const [r, g, b] = m[1].split('').map((c) => parseInt(c + c, 16));
    return { r, g, b };
  }
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(s);
  if (m) {
    const n = parseInt(m[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(s);
  if (m) return { r: clamp(Number(m[1])), g: clamp(Number(m[2])), b: clamp(Number(m[3])) };
  return null;
}

const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));

export function toHex({ r, g, b }: RGB): string {
  return '#' + [r, g, b].map((v) => clamp(v).toString(16).padStart(2, '0')).join('');
}

/** A valid #rrggbb, or the fallback. */
export function normalizeColor(input: string | undefined | null, fallback = PALETTE[0]): string {
  const rgb = parseColor(input);
  return rgb ? toHex(rgb) : fallback;
}

/** Mix `a` into `b`. t = 0 gives a, t = 1 gives b. */
export function mix(a: string, b: string, t: number): string {
  const ca = parseColor(a) ?? { r: 0, g: 0, b: 0 };
  const cb = parseColor(b) ?? { r: 255, g: 255, b: 255 };
  return toHex({ r: ca.r + (cb.r - ca.r) * t, g: ca.g + (cb.g - ca.g) * t, b: ca.b + (cb.b - ca.b) * t });
}

export function luminance(hex: string): number {
  const c = parseColor(hex) ?? { r: 0, g: 0, b: 0 };
  const f = (v: number) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}

export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Black or white, whichever reads better on the colour. */
export function readableOn(hex: string): string {
  return luminance(hex) > 0.42 ? '#1b1a18' : '#ffffff';
}

/** Darkens or lightens a colour until it reaches a contrast of `min` against `bg`. Used for text in an event's own colour. */
export function ensureContrast(color: string, bg: string, min = 4.5): string {
  const towards = luminance(bg) > 0.5 ? '#000000' : '#ffffff';
  let out = color;
  for (let i = 0; i < 12 && contrast(out, bg) < min; i++) out = mix(out, towards, 0.12);
  return out;
}

/** The next palette colour that isn't in use yet. */
export function nextColor(used: string[]): string {
  const taken = new Set(used.map((c) => c.toLowerCase()));
  return PALETTE.find((c) => !taken.has(c)) ?? PALETTE[used.length % PALETTE.length];
}
