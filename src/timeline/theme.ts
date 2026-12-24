/** One source for colours: the SVG reads this object, the page gets the same values as CSS variables. */
export interface Theme {
  name: 'light' | 'dark';
  bg: string;
  surface: string;
  surface2: string;
  raised: string;
  ink: string;
  ink2: string;
  ink3: string;
  line: string;
  lineStrong: string;
  accent: string;
  accentInk: string;
  today: string;
  danger: string;
}

export const LIGHT: Theme = {
  name: 'light',
  bg: '#f6f5f1',
  surface: '#ffffff',
  surface2: '#faf9f6',
  raised: '#ffffff',
  ink: '#1d1c1a',
  ink2: '#5c5954',
  ink3: '#8f8b84',
  line: '#ebe8e2',
  lineStrong: '#d9d5cd',
  accent: '#3558e0',
  accentInk: '#ffffff',
  today: '#e2513a',
  danger: '#c93a2b',
};

export const DARK: Theme = {
  name: 'dark',
  bg: '#121211',
  surface: '#1a1a19',
  surface2: '#1e1e1c',
  raised: '#242422',
  ink: '#edece9',
  ink2: '#aba8a2',
  ink3: '#7a7771',
  line: '#2a2a28',
  lineStrong: '#3a3936',
  accent: '#8aa2ff',
  accentInk: '#10131f',
  today: '#ff7c64',
  danger: '#ff7b6b',
};

export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement): void {
  const vars: Record<string, string> = {
    '--bg': theme.bg,
    '--surface': theme.surface,
    '--surface-2': theme.surface2,
    '--raised': theme.raised,
    '--ink': theme.ink,
    '--ink-2': theme.ink2,
    '--ink-3': theme.ink3,
    '--line': theme.line,
    '--line-strong': theme.lineStrong,
    '--accent': theme.accent,
    '--accent-ink': theme.accentInk,
    '--today': theme.today,
    '--danger': theme.danger,
  };
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  root.dataset.theme = theme.name;
  root.style.colorScheme = theme.name;
}
