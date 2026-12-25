import { useEffect, useState } from 'react';
import { MONTHS_SHORT, daysInMonth, parsePartial } from '../model/dates';
import type { DateStr } from '../model/types';

/**
 * A date that may stop at the year or the month. Three small fields work better on a phone
 * than typing a date, and make "I only know the year" an ordinary choice.
 */
export function DateInput({ value, onChange, label, idPrefix, invalid }: { value: DateStr; onChange: (v: DateStr) => void; label: string; idPrefix: string; invalid?: boolean }) {
  const read = (v: DateStr) => {
    const p = parsePartial(v);
    return p ? { year: String(p.y).padStart(4, '0'), month: p.m ?? 0, day: p.d ?? 0 } : null;
  };
  // The three parts are held here, so the month and day survive while the year is being retyped.
  const [parts, setParts] = useState(() => read(value) ?? { year: /^\d{0,4}$/.test(value) ? value : '', month: 0, day: 0 });

  const build = (p: typeof parts): DateStr => {
    if (!/^\d{4}$/.test(p.year)) return p.year; // still being typed: not a valid date yet
    if (!p.month) return p.year;
    const mm = String(p.month).padStart(2, '0');
    if (!p.day) return `${p.year}-${mm}`;
    return `${p.year}-${mm}-${String(Math.min(p.day, daysInMonth(Number(p.year), p.month))).padStart(2, '0')}`;
  };

  // Follow changes that come from outside (dragging the bar, switching events).
  useEffect(() => {
    if (value === build(parts)) return;
    const next = read(value);
    if (next) setParts(next);
    else if (value === '') setParts({ year: '', month: 0, day: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const update = (patch: Partial<typeof parts>) => {
    const next = { ...parts, ...patch };
    if (!next.month) next.day = 0;
    setParts(next);
    onChange(build(next));
  };

  const maxDay = parts.month && /^\d{4}$/.test(parts.year) ? daysInMonth(Number(parts.year), parts.month) : 31;

  return (
    <div className={'date-input' + (invalid ? ' invalid' : '')} role="group" aria-label={label}>
      <input
        id={idPrefix + '-year'}
        className="date-year"
        inputMode="numeric"
        pattern="\d{4}"
        maxLength={4}
        placeholder="Year"
        aria-label={`${label}, year`}
        value={parts.year}
        onChange={(e) => update({ year: e.target.value.replace(/\D/g, '').slice(0, 4) })}
      />
      <select id={idPrefix + '-month'} aria-label={`${label}, month`} value={parts.month} onChange={(e) => update({ month: Number(e.target.value) })}>
        <option value={0}>Month</option>
        {MONTHS_SHORT.map((name, i) => (
          <option key={name} value={i + 1}>{name}</option>
        ))}
      </select>
      <select id={idPrefix + '-day'} aria-label={`${label}, day`} value={Math.min(parts.day, maxDay)} disabled={!parts.month} onChange={(e) => update({ day: Number(e.target.value) })}>
        <option value={0}>Day</option>
        {Array.from({ length: maxDay }, (_, i) => (
          <option key={i + 1} value={i + 1}>{i + 1}</option>
        ))}
      </select>
    </div>
  );
}
