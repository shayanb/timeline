import { useMemo } from 'react';
import { MapPin, Star } from 'lucide-react';
import { formatRange, fromDayNumber, startDay, todayDay } from '../model/dates';
import { categoryOf, colorOf, spanOf } from '../model/doc';
import { useStore, visibleEvents } from '../store/store';

/** Every event in date order, grouped by year. Easier than the drawing for finding and fixing things on a phone. */
export function ListView() {
  const doc = useStore((s) => s.doc);
  const filters = useStore((s) => s.filters);
  const selectedId = useStore((s) => s.selectedId);
  const { select, startEdit, startNew } = useStore.getState();
  const today = todayDay();

  const groups = useMemo(() => {
    const events = visibleEvents(doc, filters).slice().sort((a, b) => startDay(b.start) - startDay(a.start) || a.title.localeCompare(b.title));
    const out: Array<{ year: number; events: typeof events }> = [];
    for (const ev of events) {
      const year = fromDayNumber(spanOf(ev, today).s).y;
      const last = out[out.length - 1];
      if (last && last.year === year) last.events.push(ev);
      else out.push({ year, events: [ev] });
    }
    return out;
  }, [doc, filters, today]);

  if (!groups.length) {
    return (
      <div className="empty">
        <h2>{doc.events.length ? 'Nothing matches' : 'No events yet'}</h2>
        <p>{doc.events.length ? 'Try a different search or clear the filters.' : 'Add your first event to get started.'}</p>
        {!doc.events.length && <button type="button" className="btn primary" onClick={() => startNew()}>Add event</button>}
      </div>
    );
  }

  return (
    <div className="list card">
      {groups.map((g) => (
        <section key={g.year}>
          <h3 className="list-year">{g.year}</h3>
          <ul>
            {g.events.map((ev) => {
              const cat = categoryOf(doc, ev);
              const place = [ev.place?.city, ev.place?.country].filter(Boolean).join(', ');
              return (
                <li key={ev.id}>
                  <button type="button" className={'list-row' + (ev.id === selectedId ? ' on' : '')} onClick={() => select(ev.id)} onDoubleClick={() => startEdit(ev.id)}>
                    <span className={'list-mark ' + ev.type} style={{ background: colorOf(doc, ev) }} />
                    <span className="list-main">
                      <span className="list-title">
                        {ev.title}
                        {ev.important && <Star size={12} fill="currentColor" aria-label="Important" />}
                      </span>
                      <span className="list-sub">
                        {formatRange(ev.start, ev.type === 'range' ? ev.end : undefined)}
                        {cat ? ` · ${cat.name}` : ''}
                      </span>
                    </span>
                    {place && <span className="list-place"><MapPin size={12} /> {place}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
