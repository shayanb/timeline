import { useEffect, useMemo, useState } from 'react';
import { CopyPlus, CornerDownRight, ExternalLink, MapPin, Pencil, Star, Trash2, X } from 'lucide-react';
import { COUNTRY_SUGGESTIONS } from '../insights/geo';
import { PALETTE } from '../model/colors';
import { endDay, formatDuration, formatRange, isValidDate, startDay, todayDay } from '../model/dates';
import { categoryOf, childrenMap, colorOf, spanOf, wouldCycle } from '../model/doc';
import { PRESENT, type EventType, type TimelineEvent } from '../model/types';
import { useStore } from '../store/store';
import { DateInput } from './DateInput';
import { Field, Segmented, useNarrow } from './ui';

const TYPE_OPTIONS: Array<{ value: EventType; label: string }> = [
  { value: 'range', label: 'Period' },
  { value: 'milestone', label: 'Milestone' },
  { value: 'life', label: 'Life event' },
];

const TYPE_HELP: Record<EventType, string> = {
  range: 'Something with a start and an end: a job, a home, a trip.',
  milestone: 'A single day inside a lane: a promotion, a launch.',
  life: 'A turning point, drawn as a line across every lane.',
};

/** The side panel (a bottom sheet on phones) that shows the selected event or the form to edit one. */
export function EventPanel() {
  const editing = useStore((s) => s.editing);
  const selectedId = useStore((s) => s.selectedId);
  const tab = useStore((s) => s.tab);
  const doc = useStore((s) => s.doc);
  const narrow = useNarrow();
  const selected = selectedId ? doc.events.find((e) => e.id === selectedId) : undefined;
  if (editing) return <EventForm key={editing.draft.id + editing.mode} />;
  // On a wide screen the timeline shows the details in a card next to the event itself.
  if (selected && (narrow || tab !== 'timeline')) return <EventDetails ev={selected} />;
  return null;
}

export function EventDetails({ ev, className = 'panel', style }: { ev: TimelineEvent; className?: string; style?: React.CSSProperties }) {
  const doc = useStore((s) => s.doc);
  const tab = useStore((s) => s.tab);
  const folded = useStore((s) => s.collapsedParents.has(ev.id));
  const { select, startEdit, deleteEvent, duplicateEvent, startNew, patchEvent, focusDay, toggleParent } = useStore.getState();
  const today = todayDay();
  const span = spanOf(ev, today);
  const cat = categoryOf(doc, ev);
  const color = colorOf(doc, ev);
  const parent = ev.parentId ? doc.events.find((e) => e.id === ev.parentId) : undefined;
  const kids = useMemo(() => childrenMap(doc.events).get(ev.id) ?? [], [doc.events, ev.id]);
  const place = [ev.place?.city, ev.place?.country].filter(Boolean).join(', ');
  const typeLabel = ev.type === 'range' ? 'Period' : ev.type === 'milestone' ? 'Milestone' : 'Life event';

  return (
    <aside className={className} style={style} aria-label="Selected event">
      <header className="panel-head">
        <span className="panel-swatch" style={{ background: color }} />
        <div className="panel-title">
          <h2>{ev.title}</h2>
          <p>
            {formatRange(ev.start, ev.type === 'range' ? ev.end : undefined)}
            {ev.type === 'range' && span.e > span.s ? ` · ${formatDuration(span.e - span.s + 1)}` : ''}
          </p>
        </div>
        <button type="button" className="icon-btn" onClick={() => select(null)} aria-label="Close"><X size={18} /></button>
      </header>
      <div className="panel-body">
        <div className="chips">
          <span className="chip">{typeLabel}</span>
          {cat && <span className="chip"><i style={{ background: cat.color }} />{cat.name}</span>}
          {ev.end === PRESENT && <span className="chip">Ongoing</span>}
          {ev.important && <span className="chip"><Star size={12} /> Important</span>}
        </div>
        {place && <p className="panel-line"><MapPin size={14} /> {place}</p>}
        {parent && (
          <p className="panel-line">
            <CornerDownRight size={14} /> Part of{' '}
            <button type="button" className="link" onClick={() => { select(parent.id); focusDay(spanOf(parent, today).s); }}>{parent.title}</button>
          </p>
        )}
        {ev.notes && <p className="panel-notes">{ev.notes}</p>}
        {tab !== 'timeline' && (
          <p className="panel-line"><button type="button" className="link" onClick={() => focusDay(span.s)}>Show on the timeline</button></p>
        )}
        {ev.url && (
          <p className="panel-line">
            <ExternalLink size={14} /> <a href={ev.url} target="_blank" rel="noopener noreferrer">{ev.url.replace(/^https?:\/\//, '').slice(0, 48)}</a>
          </p>
        )}
        {kids.length > 0 && (
          <div className="panel-kids">
            <h3>
              Inside this period
              <button type="button" className="link" onClick={() => toggleParent(ev.id)}>{folded ? 'Show on the timeline' : 'Fold away'}</button>
            </h3>
            <ul>
              {kids.slice().sort((a, b) => startDay(a.start) - startDay(b.start)).map((k) => (
                <li key={k.id}>
                  <button type="button" className="link" onClick={() => select(k.id)}>{k.title}</button>
                  <span>{formatRange(k.start, k.type === 'range' ? k.end : undefined)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <footer className="panel-actions">
        <button type="button" className="btn primary" onClick={() => startEdit(ev.id)}><Pencil size={15} /> Edit</button>
        <button type="button" className="btn" onClick={() => patchEvent(ev.id, { important: !ev.important }, 'Toggle important')} aria-pressed={!!ev.important} title={ev.important ? 'Unmark as important' : 'Mark as important'}>
          <Star size={15} fill={ev.important ? 'currentColor' : 'none'} />
        </button>
        {ev.type === 'range' && (
          <button type="button" className="btn" onClick={() => startNew({ parentId: ev.id, categoryId: ev.categoryId, start: ev.start, type: 'milestone' })} title="Add an event inside this period">
            <CornerDownRight size={15} /> <span className="wide-only">Add inside</span>
          </button>
        )}
        <button type="button" className="btn" onClick={() => duplicateEvent(ev.id)} title="Duplicate" aria-label="Duplicate"><CopyPlus size={15} /></button>
        <span className="spacer" />
        <button type="button" className="btn danger" onClick={() => deleteEvent(ev.id)} title="Delete" aria-label="Delete"><Trash2 size={15} /></button>
      </footer>
    </aside>
  );
}

function EventForm() {
  const editing = useStore((s) => s.editing)!;
  const doc = useStore((s) => s.doc);
  const { saveEvent, cancelEdit, deleteEvent, addCategory, focusDay } = useStore.getState();
  const [draft, setDraft] = useState<TimelineEvent>(editing.draft);
  const [ongoing, setOngoing] = useState(editing.draft.end === PRESENT);
  const [hasEnd, setHasEnd] = useState(!!editing.draft.end);
  const [tried, setTried] = useState(false);
  const [newCat, setNewCat] = useState<string | null>(null);
  const [more, setMore] = useState(!!(editing.draft.url || editing.draft.emoji || editing.draft.place?.lat !== undefined || editing.draft.row !== undefined));
  const isNew = editing.mode === 'new';

  const set = (patch: Partial<TimelineEvent>) => setDraft((d) => ({ ...d, ...patch }));
  const setPlace = (patch: Partial<NonNullable<TimelineEvent['place']>>) =>
    setDraft((d) => {
      const place = { ...(d.place ?? {}), ...patch };
      for (const k of Object.keys(place) as (keyof typeof place)[]) if (place[k] === '' || place[k] === undefined) delete place[k];
      return { ...d, place: Object.keys(place).length ? place : undefined };
    });

  const end = draft.type === 'range' ? (ongoing ? PRESENT : hasEnd ? draft.end : undefined) : undefined;
  const errors: Record<string, string> = {};
  if (!draft.title.trim()) errors.title = 'Give it a name.';
  if (!isValidDate(draft.start)) errors.start = 'Enter at least a year.';
  if (draft.type === 'range' && hasEnd && !ongoing) {
    if (!end || !isValidDate(end)) errors.end = 'Enter at least a year, or switch the end off.';
    else if (isValidDate(draft.start) && endDay(end) < startDay(draft.start)) errors.end = 'The end is before the start.';
  }
  const valid = Object.keys(errors).length === 0;

  const parents = useMemo(
    () => doc.events.filter((e) => e.type === 'range' && e.id !== draft.id && !wouldCycle(doc.events, draft.id, e.id)).sort((a, b) => startDay(a.start) - startDay(b.start)),
    [doc.events, draft.id],
  );
  const cat = doc.categories.find((c) => c.id === draft.categoryId);

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (!valid) return;
    let categoryId = draft.categoryId;
    if (newCat !== null && newCat.trim()) categoryId = addCategory(newCat.trim());
    const ev: TimelineEvent = { ...draft, categoryId, end };
    saveEvent(ev);
    // Bring the event into view if it was saved off screen.
    const { view, width } = useStore.getState();
    const day = startDay(ev.start);
    if (view && width && (day < view.start || day > view.start + width / view.pxPerDay)) focusDay(day);
  };

  // Ctrl/Cmd + Enter saves from anywhere in the form.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') submit();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <aside className="panel panel-form" aria-label={isNew ? 'New event' : 'Edit event'}>
      <header className="panel-head">
        <div className="panel-title"><h2>{isNew ? 'New event' : 'Edit event'}</h2></div>
        <button type="button" className="icon-btn" onClick={cancelEdit} aria-label="Cancel"><X size={18} /></button>
      </header>
      <form className="panel-body form" onSubmit={submit} noValidate>
        <Field label="Title" error={tried ? errors.title : undefined}>
          <input type="text" value={draft.title} onChange={(e) => set({ title: e.target.value })} placeholder="What happened?" autoFocus={isNew} data-autofocus />
        </Field>

        <div className="field">
          <span className="field-label">Kind</span>
          <Segmented label="Kind of event" value={draft.type} options={TYPE_OPTIONS} onChange={(type) => set({ type })} />
          <span className="field-hint">{TYPE_HELP[draft.type]}</span>
        </div>

        <div className="field">
          <span className="field-label">{draft.type === 'range' ? 'From' : 'Date'}</span>
          <DateInput idPrefix="start" label={draft.type === 'range' ? 'Start date' : 'Date'} value={draft.start} onChange={(start) => set({ start })} invalid={tried && !!errors.start} />
          {tried && errors.start ? <span className="field-error">{errors.start}</span> : <span className="field-hint">Month and day are optional.</span>}
        </div>

        {draft.type === 'range' && (
          <div className="field">
            <span className="field-label">To</span>
            <div className="toggle-row">
              <label className="check"><input type="checkbox" checked={ongoing} onChange={(e) => { setOngoing(e.target.checked); if (e.target.checked) setHasEnd(true); }} /> Still going on</label>
              {!ongoing && (
                <label className="check"><input type="checkbox" checked={hasEnd} onChange={(e) => { setHasEnd(e.target.checked); if (e.target.checked && !draft.end) set({ end: draft.start }); }} /> Has an end date</label>
              )}
            </div>
            {!ongoing && hasEnd && (
              <DateInput idPrefix="end" label="End date" value={draft.end && draft.end !== PRESENT ? draft.end : ''} onChange={(v) => set({ end: v })} invalid={tried && !!errors.end} />
            )}
            {tried && errors.end && <span className="field-error">{errors.end}</span>}
          </div>
        )}

        <div className="field">
          <span className="field-label">Category</span>
          {newCat === null ? (
            <select
              aria-label="Category"
              value={draft.categoryId ?? ''}
              onChange={(e) => {
                if (e.target.value === '__new__') setNewCat('');
                else set({ categoryId: e.target.value || undefined });
              }}
            >
              <option value="">None</option>
              {doc.categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
              <option value="__new__">New category…</option>
            </select>
          ) : (
            <div className="inline">
              <input type="text" aria-label="New category name" placeholder="Category name" value={newCat} onChange={(e) => setNewCat(e.target.value)} autoFocus />
              <button type="button" className="btn" onClick={() => setNewCat(null)}>Cancel</button>
            </div>
          )}
        </div>

        <div className="field">
          <span className="field-label">Colour</span>
          <div className="swatches" role="radiogroup" aria-label="Colour">
            <button type="button" role="radio" aria-checked={!draft.color} className={'swatch auto' + (!draft.color ? ' on' : '')} onClick={() => set({ color: undefined })} title="Same as its category">
              <i style={{ background: cat?.color ?? '#7b8494' }} />
              <span>Category</span>
            </button>
            {PALETTE.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={draft.color?.toLowerCase() === c} aria-label={`Colour ${c}`} className={'swatch' + (draft.color?.toLowerCase() === c ? ' on' : '')} onClick={() => set({ color: c })}>
                <i style={{ background: c }} />
              </button>
            ))}
            <label className="swatch custom" title="Pick any colour">
              <input type="color" aria-label="Custom colour" value={draft.color ?? cat?.color ?? '#4c7ef3'} onChange={(e) => set({ color: e.target.value })} />
            </label>
          </div>
        </div>

        <label className="check"><input type="checkbox" checked={!!draft.important} onChange={(e) => set({ important: e.target.checked })} /> Important <span className="muted">(drawn in full colour with a star)</span></label>

        <div className="grid2">
          <Field label="City">
            <input type="text" value={draft.place?.city ?? ''} onChange={(e) => setPlace({ city: e.target.value })} placeholder="Lisbon" autoComplete="off" />
          </Field>
          <Field label="Country">
            <input type="text" list="country-list" value={draft.place?.country ?? ''} onChange={(e) => setPlace({ country: e.target.value })} placeholder="Portugal" autoComplete="off" />
          </Field>
        </div>
        <datalist id="country-list">
          {COUNTRY_SUGGESTIONS.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>

        {draft.type !== 'life' && (
          <Field label="Part of" hint="Shows this event on the rows under a longer period.">
            <select value={draft.parentId ?? ''} onChange={(e) => set({ parentId: e.target.value || undefined })}>
              <option value="">Nothing</option>
              {parents.map((p) => (
                <option key={p.id} value={p.id}>{p.title}</option>
              ))}
            </select>
          </Field>
        )}

        <Field label="Notes">
          <textarea rows={3} value={draft.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} placeholder="Anything worth remembering" />
        </Field>

        {more ? (
          <>
            <Field label="Link">
              <input type="url" inputMode="url" value={draft.url ?? ''} onChange={(e) => set({ url: e.target.value })} placeholder="https://…" />
            </Field>
            {draft.type === 'milestone' && (
              <Field label="Emoji marker" hint="Shown in place of the diamond.">
                <input type="text" className="narrow" maxLength={4} value={draft.emoji ?? ''} onChange={(e) => set({ emoji: e.target.value })} placeholder="🚀" />
              </Field>
            )}
            <div className="grid2">
              <Field label="Latitude" hint="Only needed when the map can't find the city.">
                <input type="number" step="any" min={-90} max={90} value={draft.place?.lat ?? ''} onChange={(e) => setPlace({ lat: e.target.value === '' ? undefined : Number(e.target.value) })} />
              </Field>
              <Field label="Longitude">
                <input type="number" step="any" min={-180} max={180} value={draft.place?.lng ?? ''} onChange={(e) => setPlace({ lng: e.target.value === '' ? undefined : Number(e.target.value) })} />
              </Field>
            </div>
            <Field label="Preferred row" hint="Rows are arranged for you. A number here asks for that row when it is free.">
              <input type="number" className="narrow" min={0} max={30} value={draft.row ?? ''} onChange={(e) => set({ row: e.target.value === '' ? undefined : Number(e.target.value) })} />
            </Field>
          </>
        ) : (
          <button type="button" className="link more" onClick={() => setMore(true)}>More options: link, emoji, map position, row</button>
        )}
        <button type="submit" hidden />
      </form>
      <footer className="panel-actions">
        <button type="button" className="btn primary" onClick={() => submit()}>{isNew ? 'Add event' : 'Save'}</button>
        <button type="button" className="btn" onClick={cancelEdit}>Cancel</button>
        <span className="spacer" />
        {!isNew && <button type="button" className="btn danger" onClick={() => deleteEvent(draft.id)} aria-label="Delete" title="Delete"><Trash2 size={15} /></button>}
      </footer>
    </aside>
  );
}
