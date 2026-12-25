import { useState } from 'react';
import { ArrowDown, ArrowUp, CopyPlus, Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import { sampleDoc } from '../data/sample';
import { isValidDate } from '../model/dates';
import { useStore } from '../store/store';
import { storageAvailable } from '../store/persist';
import { DateInput } from './DateInput';
import { Field, Modal } from './ui';

function timeAgo(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (!isFinite(mins) || mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} d ago`;
  return new Date(iso).toLocaleDateString();
}

export function LibraryDialog({ onClose }: { onClose: () => void }) {
  const library = useStore((s) => s.library);
  const currentId = useStore((s) => s.doc.id);
  const { openTimeline, newTimeline, deleteTimeline, duplicateTimeline, addTimeline } = useStore.getState();
  const [confirm, setConfirm] = useState<string | null>(null);
  const [name, setName] = useState('');

  return (
    <Modal title="Your timelines" onClose={onClose}>
      <p className="muted">Timelines are kept in this browser on this device. Each one can also be saved to a file on your disk, under More, then Saving and backup.</p>
      <ul className="rows">
        {library.map((item) => (
          <li key={item.id} className={'row' + (item.id === currentId ? ' current' : '')}>
            <button type="button" className="row-main" onClick={() => { openTimeline(item.id); onClose(); }}>
              <strong>{item.title || 'Untitled'}</strong>
              <span>{item.count} events · edited {timeAgo(item.updatedAt)}{item.id === currentId ? ' · open now' : ''}</span>
            </button>
            {confirm === item.id ? (
              <>
                <button type="button" className="btn danger" onClick={() => { deleteTimeline(item.id); setConfirm(null); }}>Delete for good</button>
                <button type="button" className="btn" onClick={() => setConfirm(null)}>Keep</button>
              </>
            ) : (
              <>
                {item.id === currentId && (
                  <button type="button" className="icon-btn" title="Duplicate" aria-label={`Duplicate ${item.title}`} onClick={() => { duplicateTimeline(); onClose(); }}><CopyPlus size={16} /></button>
                )}
                <button type="button" className="icon-btn" title="Delete" aria-label={`Delete ${item.title}`} onClick={() => setConfirm(item.id)}><Trash2 size={16} /></button>
              </>
            )}
          </li>
        ))}
      </ul>
      <form
        className="inline new-row"
        onSubmit={(e) => {
          e.preventDefault();
          newTimeline(name.trim() || undefined);
          onClose();
        }}
      >
        <input type="text" placeholder="Name for a new timeline" aria-label="Name for a new timeline" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn primary"><Plus size={15} /> New timeline</button>
      </form>
      <button type="button" className="link" onClick={() => { addTimeline(sampleDoc()); onClose(); }}>Open the sample timeline</button>
    </Modal>
  );
}

export function CategoriesDialog({ onClose }: { onClose: () => void }) {
  const doc = useStore((s) => s.doc);
  const { patchCategory, deleteCategory, moveCategory, addCategory } = useStore.getState();
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);
  const counts = new Map<string, number>();
  for (const e of doc.events) if (e.categoryId) counts.set(e.categoryId, (counts.get(e.categoryId) ?? 0) + 1);

  return (
    <Modal title="Categories" onClose={onClose}>
      <p className="muted">Each category is a lane on the timeline, in this order.</p>
      <ul className="rows">
        {doc.categories.map((c, i) => (
          <li key={c.id} className="row cat-row">
            <label className="swatch custom" title="Colour">
              <input type="color" aria-label={`Colour of ${c.name}`} value={c.color} onChange={(e) => patchCategory(c.id, { color: e.target.value })} />
            </label>
            <input type="text" className="cat-name" aria-label="Category name" defaultValue={c.name} key={c.id + c.name} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== c.name) patchCategory(c.id, { name: v }); }} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
            <span className="muted count">{counts.get(c.id) ?? 0}</span>
            {confirm === c.id ? (
              <>
                <button type="button" className="btn danger" onClick={() => { deleteCategory(c.id); setConfirm(null); }}>Delete</button>
                <button type="button" className="btn" onClick={() => setConfirm(null)}>Keep</button>
              </>
            ) : (
              <>
                <button type="button" className="icon-btn" aria-label={c.hidden ? `Show ${c.name}` : `Hide ${c.name}`} title={c.hidden ? 'Show' : 'Hide'} onClick={() => patchCategory(c.id, { hidden: !c.hidden })}>{c.hidden ? <EyeOff size={16} /> : <Eye size={16} />}</button>
                <button type="button" className="icon-btn" aria-label={`Move ${c.name} up`} disabled={i === 0} onClick={() => moveCategory(c.id, -1)}><ArrowUp size={16} /></button>
                <button type="button" className="icon-btn" aria-label={`Move ${c.name} down`} disabled={i === doc.categories.length - 1} onClick={() => moveCategory(c.id, 1)}><ArrowDown size={16} /></button>
                <button type="button" className="icon-btn" aria-label={`Delete ${c.name}`} title="Delete" onClick={() => ((counts.get(c.id) ?? 0) > 0 ? setConfirm(c.id) : deleteCategory(c.id))}><Trash2 size={16} /></button>
              </>
            )}
          </li>
        ))}
        {!doc.categories.length && <li className="muted">No categories yet.</li>}
      </ul>
      {confirm && <p className="muted">Deleting a category keeps its events; they move to "Other".</p>}
      <form
        className="inline new-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) addCategory(name.trim());
          setName('');
        }}
      >
        <input type="text" placeholder="New category" aria-label="New category name" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn primary" disabled={!name.trim()}><Plus size={15} /> Add</button>
      </form>
    </Modal>
  );
}

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const doc = useStore((s) => s.doc);
  const { commit, toast } = useStore.getState();
  const [title, setTitle] = useState(doc.title);
  const [description, setDescription] = useState(doc.description ?? '');
  const [birth, setBirth] = useState(doc.birthDate ?? '');
  const [confirmClear, setConfirmClear] = useState(false);

  const save = () => {
    commit('Timeline settings', (d) => {
      d.title = title.trim() || 'Untitled timeline';
      d.description = description.trim() || undefined;
      d.birthDate = isValidDate(birth) ? birth : undefined;
    });
    onClose();
  };

  return (
    <Modal
      title="Timeline settings"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn primary" onClick={save}>Save</button>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </>
      }
    >
      <div className="form">
        <Field label="Name"><input type="text" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Description"><textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <div className="field">
          <span className="field-label">Birth date</span>
          <DateInput idPrefix="birth" label="Birth date" value={birth} onChange={setBirth} />
          <span className="field-hint">Optional. Shows your age next to each year on the timeline.</span>
        </div>
        <div className="field">
          <span className="field-label">Storage</span>
          <span className="field-hint">
            {storageAvailable()
              ? 'This timeline is saved in this browser as you work. Nothing is sent anywhere.'
              : 'This browser is not letting the app store data, so changes last only until the page closes. Export a file to keep them.'}
          </span>
          <button type="button" className="link" onClick={() => useStore.getState().openDialog('storage')}>Save to a file or make a backup…</button>
        </div>
        <div className="field danger-zone">
          <span className="field-label">Remove all events</span>
          {confirmClear ? (
            <div className="inline">
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  commit('Clear all', (d) => {
                    d.events = [];
                  });
                  toast('Removed every event.', { label: 'Undo', run: () => useStore.getState().undo() });
                  onClose();
                }}
              >
                Remove {doc.events.length} events
              </button>
              <button type="button" className="btn" onClick={() => setConfirmClear(false)}>Keep them</button>
            </div>
          ) : (
            <button type="button" className="btn" onClick={() => setConfirmClear(true)} disabled={!doc.events.length}>Clear this timeline…</button>
          )}
          <span className="field-hint">Categories stay. You can undo this.</span>
        </div>
      </div>
    </Modal>
  );
}

const SHORTCUTS: Array<[string, string]> = [
  ['N', 'New event'],
  ['/', 'Search'],
  ['+ and −', 'Zoom in and out'],
  ['F or 0', 'Fit everything'],
  ['T', 'Go to today'],
  ['← and →', 'Move through time'],
  ['Enter', 'Edit the selected event'],
  ['Delete', 'Delete the selected event'],
  ['Esc', 'Close or deselect'],
  ['Ctrl/⌘ Z', 'Undo'],
  ['Ctrl/⌘ Shift Z', 'Redo'],
  ['Ctrl/⌘ Enter', 'Save the form'],
  ['Ctrl/⌘ + scroll, or pinch', 'Zoom at the pointer'],
  ['Shift + scroll, or drag', 'Move through time'],
  ['Double-click a lane', 'New event on that day'],
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Keyboard and mouse" onClose={onClose}>
      <dl className="shortcuts">
        {SHORTCUTS.map(([k, v]) => (
          <div key={k}>
            <dt><kbd>{k}</kbd></dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}
