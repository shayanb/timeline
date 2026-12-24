import { MONTHS_SHORT, dayNumber, fromDayNumber } from '../model/dates';

export interface Tick {
  /** Day number where the tick's period starts. */
  day: number;
  /** Day number where the next period starts. */
  next: number;
  label: string;
}

export interface Axis {
  major: Tick[];
  minor: Tick[];
  minorUnit: 'day' | 'week' | 'month' | 'quarter' | 'year' | 'decade';
}

function monthTicks(from: number, to: number, step: number, label: (y: number, m: number, w: number) => string, pxPerDay: number): Tick[] {
  const a = fromDayNumber(from);
  let y = a.y;
  let m = Math.floor((a.m - 1) / step) * step + 1;
  const out: Tick[] = [];
  for (let guard = 0; guard < 4000; guard++) {
    const day = dayNumber(y, m, 1);
    if (day > to) break;
    let ny = y;
    let nm = m + step;
    while (nm > 12) { nm -= 12; ny += 1; }
    const next = dayNumber(ny, nm, 1);
    out.push({ day, next, label: label(y, m, (next - day) * pxPerDay) });
    y = ny;
    m = nm;
  }
  return out;
}

function yearTicks(from: number, to: number, step: number, label: (y: number, w: number) => string, pxPerDay: number): Tick[] {
  let y = Math.floor(fromDayNumber(from).y / step) * step;
  const out: Tick[] = [];
  for (let guard = 0; guard < 4000; guard++) {
    const day = dayNumber(y, 1, 1);
    if (day > to) break;
    const next = dayNumber(y + step, 1, 1);
    out.push({ day, next, label: label(y, (next - day) * pxPerDay) });
    y += step;
  }
  return out;
}

function dayTicks(from: number, to: number, step: number, label: (day: number) => string): Tick[] {
  const out: Tick[] = [];
  let day = Math.floor(from);
  if (step === 7) day -= ((day + 3) % 7 + 7) % 7; // back to Monday (1970-01-01 was a Thursday)
  for (; day <= to; day += step) out.push({ day, next: day + step, label: label(day) });
  return out;
}

/** Picks the two rows of the time axis for the current zoom. */
export function computeAxis(from: number, to: number, pxPerDay: number): Axis {
  const monthW = pxPerDay * 30.44;
  const yearW = pxPerDay * 365.25;
  const monthYear = (y: number, m: number) => `${MONTHS_SHORT[m - 1]} ${y}`;

  if (pxPerDay >= 22) {
    return {
      minorUnit: 'day',
      major: monthTicks(from, to, 1, monthYear, pxPerDay),
      minor: dayTicks(from, to, 1, (d) => String(fromDayNumber(d).d)),
    };
  }
  if (pxPerDay >= 4.5) {
    return {
      minorUnit: 'week',
      major: monthTicks(from, to, 1, monthYear, pxPerDay),
      minor: dayTicks(from, to, 7, (d) => String(fromDayNumber(d).d)),
    };
  }
  if (monthW >= 22) {
    return {
      minorUnit: 'month',
      major: yearTicks(from, to, 1, (y) => String(y), pxPerDay),
      minor: monthTicks(from, to, 1, (_y, m, w) => (w >= 34 ? MONTHS_SHORT[m - 1] : MONTHS_SHORT[m - 1][0]), pxPerDay),
    };
  }
  if (yearW >= 150) {
    return {
      minorUnit: 'quarter',
      major: yearTicks(from, to, 1, (y) => String(y), pxPerDay),
      minor: monthTicks(from, to, 3, (_y, m) => `Q${(m - 1) / 3 + 1}`, pxPerDay),
    };
  }
  if (yearW >= 30) {
    return {
      minorUnit: 'year',
      major: yearTicks(from, to, 10, (y) => `${y}s`, pxPerDay),
      minor: yearTicks(from, to, 1, (y, w) => (w >= 38 ? String(y) : `’${String(y).slice(-2)}`), pxPerDay),
    };
  }
  const step = yearW >= 12 ? 5 : yearW >= 5 ? 10 : yearW >= 1.2 ? 50 : 100;
  return {
    minorUnit: 'decade',
    major: [],
    minor: yearTicks(from, to, step, (y) => String(y), pxPerDay),
  };
}

/** The unit dragging snaps to at this zoom. */
export function snapUnit(pxPerDay: number): 'day' | 'month' {
  return pxPerDay >= 1.2 ? 'day' : 'month';
}
