import { create } from 'zustand';
import { sampleDoc } from '../data/sample';
import { importToDoc, mergeImport, type ImportResult } from '../io/common';
import { nextColor } from '../model/colors';
import { todayDay } from '../model/dates';
import { emptyDoc, extentOf, repairDoc, slug, uid, wouldCycle } from '../model/doc';
import type { Category, EventType, TimelineDoc, TimelineEvent } from '../model/types';
import {
  deleteDoc, entryOf, loadDoc, loadIndex, loadPrefs, saveDoc, saveIndex, savePrefs, storageAvailable,
  type LibraryEntry, type Prefs,
} from './persist';

export interface ViewState {
  /** Day number at the left edge. */
  start: number;
  pxPerDay: number;
}

export interface Filters {
  text: string;
  types: Record<EventType, boolean>;
  importantOnly: boolean;
}

export type Dialog = null | 'import' | 'share' | 'categories' | 'settings' | 'library' | 'shortcuts';
export type Tab = 'timeline' | 'list' | 'places';

export interface Toast {
  id: number;
  message: string;
  action?: { label: string; run: () => void };
}

export interface Editing {
  mode: 'new' | 'edit';
  draft: TimelineEvent;
}

interface State {
  doc: TimelineDoc;
  library: LibraryEntry[];
  past: TimelineDoc[];
  future: TimelineDoc[];
  prefs: Prefs;
  /** False when the browser would not store the data; the app then says so. */
  durable: boolean;

  view: ViewState | null;
  /** Bumped to ask the timeline to fit everything in view. */
  fitRequest: number;
  /** Bumped with a target day to ask the timeline to centre on it. */
  focusRequest: { n: number; day: number } | null;
  width: number;

  tab: Tab;
  selectedId: string | null;
  editing: Editing | null;
  dialog: Dialog;
  /** Text or a file handed to the import dialog from outside (a dropped file, a shared link). */
  pendingImport: ImportResult | null;
  filters: Filters;
  collapsedParents: Set<string>;
  toasts: Toast[];

  // documents
  /** Changes the document. `history: false` is for view-like changes (folding a lane) that undo should skip. */
  commit: (label: string, mutate: (doc: TimelineDoc) => void, opts?: { history?: boolean }) => void;
  undo: () => void;
  redo: () => void;
  openTimeline: (id: string) => void;
  newTimeline: (title?: string) => void;
  addTimeline: (doc: TimelineDoc) => void;
  deleteTimeline: (id: string) => void;
  duplicateTimeline: () => void;
  applyImport: (result: ImportResult, mode: 'merge' | 'replace' | 'new', selected?: ReadonlySet<string>) => void;

  // events and categories
  saveEvent: (ev: TimelineEvent) => void;
  deleteEvent: (id: string) => void;
  duplicateEvent: (id: string) => void;
  patchEvent: (id: string, patch: Partial<TimelineEvent>, label?: string) => void;
  addCategory: (name: string, color?: string) => string;
  patchCategory: (id: string, patch: Partial<Category>) => void;
  deleteCategory: (id: string) => void;
  moveCategory: (id: string, delta: number) => void;

  // interface
  setView: (view: ViewState) => void;
  setWidth: (w: number) => void;
  requestFit: () => void;
  focusDay: (day: number) => void;
  setTab: (tab: Tab) => void;
  select: (id: string | null) => void;
  startNew: (seed?: Partial<TimelineEvent>) => void;
  startEdit: (id: string) => void;
  cancelEdit: () => void;
  openDialog: (d: Dialog) => void;
  setPendingImport: (r: ImportResult | null) => void;
  setFilters: (patch: Partial<Filters>) => void;
  clearFilters: () => void;
  toggleParent: (id: string) => void;
  setPrefs: (patch: Partial<Prefs>) => void;
  toast: (message: string, action?: Toast['action']) => void;
  dismissToast: (id: number) => void;
}

const HISTORY_LIMIT = 80;
let toastSeq = 1;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
const deletedHere = new Set<string>();

function clone(doc: TimelineDoc): TimelineDoc {
  return JSON.parse(JSON.stringify(doc)) as TimelineDoc;
}

function boot(): Pick<State, 'doc' | 'library' | 'prefs' | 'durable'> {
  const prefs = loadPrefs();
  const index = loadIndex();
  let doc: TimelineDoc | null = index.current ? loadDoc(index.current) : null;
  if (!doc) {
    for (const item of index.items) {
      doc = loadDoc(item.id);
      if (doc) break;
    }
  }
  let library = index.items.filter((i) => i.id !== doc?.id);
  if (!doc) {
    // First visit: start with the sample so there is something to look at.
    doc = sampleDoc();
    library = [];
  }
  library = [entryOf(doc), ...library];
  return { doc, library, prefs, durable: storageAvailable() };
}

export const defaultFilters = (): Filters => ({ text: '', types: { range: true, milestone: true, life: true }, importantOnly: false });

export const useStore = create<State>()((set, get) => {
  /** Writes the current document and the list of timelines, shortly after the last change. */
  const persistSoon = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(persistNow, 250);
  };
  /** Timelines another tab has added since this one loaded are kept; ones deleted here stay deleted. */
  const mergedLibrary = (library: LibraryEntry[]): LibraryEntry[] => {
    const mine = new Set(library.map((i) => i.id));
    const others = loadIndex().items.filter((i) => i && i.id && !mine.has(i.id) && !deletedHere.has(i.id));
    return others.length ? [...library, ...others] : library;
  };
  const persistNow = () => {
    saveTimer = null;
    const { doc } = get();
    const library = mergedLibrary(get().library);
    if (library !== get().library) set({ library });
    const ok = saveDoc(doc) && saveIndex({ current: doc.id, items: library });
    if (ok !== get().durable) set({ durable: ok });
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => saveTimer && persistNow());
    document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && saveTimer && persistNow());
    // Another tab saved: pick up timelines it added.
    window.addEventListener('storage', (e) => {
      if (e.key && !e.key.endsWith(':index')) return;
      const library = mergedLibrary(get().library);
      if (library !== get().library) set({ library });
    });
  }

  const withEntry = (library: LibraryEntry[], doc: TimelineDoc) => {
    const entry = entryOf(doc);
    return library.some((i) => i.id === doc.id) ? library.map((i) => (i.id === doc.id ? entry : i)) : [entry, ...library];
  };

  /** Switches to another document, saving the one that was open first. */
  const show = (doc: TimelineDoc) => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
    const leaving = get().doc;
    // The untouched sample is not worth keeping in the list; anything else is saved before leaving it.
    const untouchedSample = leaving.id === 't_sample' && get().past.length === 0 && !loadDoc(leaving.id);
    if (leaving.id !== doc.id) {
      if (untouchedSample) set((s) => ({ library: s.library.filter((i) => i.id !== leaving.id) }));
      else if (get().library.some((i) => i.id === leaving.id)) saveDoc(leaving); // not when it was just deleted
    }
    set((s) => ({
      doc,
      library: withEntry(s.library, doc),
      past: [],
      future: [],
      selectedId: null,
      editing: null,
      view: null,
      collapsedParents: new Set(),
      filters: defaultFilters(),
      fitRequest: s.fitRequest + 1,
    }));
    persistSoon();
  };

  return {
    ...boot(),
    past: [],
    future: [],
    view: null,
    fitRequest: 0,
    focusRequest: null,
    width: 0,
    tab: 'timeline',
    selectedId: null,
    editing: null,
    dialog: null,
    pendingImport: null,
    filters: defaultFilters(),
    collapsedParents: new Set(),
    toasts: [],

    commit: (_label, mutate, opts) => {
      const before = get().doc;
      const next = clone(before);
      mutate(next);
      repairDoc(next);
      next.updatedAt = new Date().toISOString();
      const keep = opts?.history !== false;
      set((s) => ({
        doc: next,
        past: keep ? [...s.past.slice(-HISTORY_LIMIT + 1), before] : s.past,
        future: keep ? [] : s.future,
        library: withEntry(s.library, next),
      }));
      persistSoon();
    },

    undo: () => {
      const { past, doc, future } = get();
      if (!past.length) return;
      const prev = past[past.length - 1];
      set((s) => ({ doc: prev, past: past.slice(0, -1), future: [doc, ...future], library: withEntry(s.library, prev), editing: null }));
      persistSoon();
    },

    redo: () => {
      const { past, doc, future } = get();
      if (!future.length) return;
      const next = future[0];
      set((s) => ({ doc: next, past: [...past, doc], future: future.slice(1), library: withEntry(s.library, next), editing: null }));
      persistSoon();
    },

    openTimeline: (id) => {
      if (id === get().doc.id) return;
      const doc = loadDoc(id);
      if (!doc) {
        get().toast('That timeline could not be opened.');
        set((s) => ({ library: s.library.filter((i) => i.id !== id) }));
        return;
      }
      show(doc);
    },

    newTimeline: (title) => show(emptyDoc(title || 'Untitled timeline')),

    addTimeline: (doc) => {
      const copy = clone(doc);
      if (get().library.some((i) => i.id === copy.id)) copy.id = uid('t_');
      repairDoc(copy);
      show(copy);
    },

    deleteTimeline: (id) => {
      const { doc, library } = get();
      const rest = library.filter((i) => i.id !== id);
      deletedHere.add(id);
      deleteDoc(id);
      if (id !== doc.id) {
        set({ library: rest });
        saveIndex({ current: doc.id, items: rest });
        return;
      }
      set({ library: rest, past: [] });
      const next = rest.map((i) => loadDoc(i.id)).find(Boolean) ?? emptyDoc();
      show(next);
      deleteDoc(id);
    },

    duplicateTimeline: () => {
      const copy = clone(get().doc);
      copy.id = uid('t_');
      copy.title = copy.title + ' (copy)';
      copy.createdAt = copy.updatedAt = new Date().toISOString();
      show(copy);
    },

    applyImport: (result, mode, selected) => {
      const picked: ImportResult = selected ? { ...result, events: result.events.filter((e) => selected.has(e.id)) } : result;
      if (mode === 'new') {
        show(importToDoc(picked));
        get().toast(`Opened a new timeline with ${picked.events.length} events.`);
        return;
      }
      if (mode === 'replace') {
        const fresh = importToDoc(picked, get().doc.title);
        get().commit('Replace with import', (doc) => {
          doc.categories = fresh.categories;
          doc.events = fresh.events;
          if (fresh.birthDate) doc.birthDate = fresh.birthDate;
        });
        set((s) => ({ fitRequest: s.fitRequest + 1, selectedId: null }));
        get().toast(`Replaced with ${fresh.events.length} imported events.`, { label: 'Undo', run: () => get().undo() });
        return;
      }
      const { doc: merged, summary } = mergeImport(get().doc, picked);
      get().commit('Import', (doc) => {
        doc.categories = merged.categories;
        doc.events = merged.events;
        if (!doc.birthDate && picked.birthDate) doc.birthDate = picked.birthDate;
      });
      set((s) => ({ fitRequest: s.fitRequest + 1 }));
      const skipped = summary.skipped ? `, ${summary.skipped} already there` : '';
      get().toast(`Added ${summary.added} events${skipped}.`, { label: 'Undo', run: () => get().undo() });
    },

    saveEvent: (ev) => {
      const exists = get().doc.events.some((e) => e.id === ev.id);
      get().commit(exists ? 'Edit event' : 'Add event', (doc) => {
        const clean: TimelineEvent = { ...ev, title: ev.title.trim() };
        if (clean.type !== 'range') delete clean.end;
        if (clean.parentId && (clean.parentId === clean.id || wouldCycle(doc.events, clean.id, clean.parentId))) delete clean.parentId;
        for (const k of Object.keys(clean) as (keyof TimelineEvent)[]) {
          if (clean[k] === undefined || clean[k] === '' || clean[k] === false) delete clean[k];
        }
        const i = doc.events.findIndex((e) => e.id === clean.id);
        if (i >= 0) doc.events[i] = clean;
        else doc.events.push(clean);
      });
      set({ editing: null, selectedId: ev.id });
    },

    deleteEvent: (id) => {
      const ev = get().doc.events.find((e) => e.id === id);
      if (!ev) return;
      get().commit('Delete event', (doc) => {
        doc.events = doc.events.filter((e) => e.id !== id);
        // Children move up to the deleted event's own parent.
        for (const e of doc.events) if (e.parentId === id) e.parentId = ev.parentId;
      });
      set({ selectedId: null, editing: null });
      get().toast(`Deleted "${ev.title}".`, { label: 'Undo', run: () => get().undo() });
    },

    duplicateEvent: (id) => {
      const ev = get().doc.events.find((e) => e.id === id);
      if (!ev) return;
      const copy: TimelineEvent = { ...ev, id: uid('e_'), title: ev.title + ' (copy)' };
      delete copy.row;
      set({ editing: { mode: 'new', draft: copy }, selectedId: null });
    },

    patchEvent: (id, patch, label = 'Edit event') => {
      get().commit(label, (doc) => {
        const ev = doc.events.find((e) => e.id === id);
        if (ev) Object.assign(ev, patch);
      });
    },

    addCategory: (name, color) => {
      let id = slug(name);
      get().commit('Add category', (doc) => {
        while (doc.categories.some((c) => c.id === id)) id += '-2';
        doc.categories.push({ id, name: name.trim(), color: color ?? nextColor(doc.categories.map((c) => c.color)) });
      });
      return id;
    },

    patchCategory: (id, patch) => {
      // Folding or hiding a lane changes the view, not the timeline: it stays out of the undo history.
      const viewOnly = Object.keys(patch).every((k) => k === 'collapsed' || k === 'hidden');
      get().commit(
        'Edit category',
        (doc) => {
          const c = doc.categories.find((x) => x.id === id);
          if (c) Object.assign(c, patch);
        },
        { history: !viewOnly },
      );
    },

    deleteCategory: (id) => {
      get().commit('Delete category', (doc) => {
        doc.categories = doc.categories.filter((c) => c.id !== id);
        for (const e of doc.events) if (e.categoryId === id) delete e.categoryId;
      });
    },

    moveCategory: (id, delta) => {
      get().commit('Reorder categories', (doc) => {
        const i = doc.categories.findIndex((c) => c.id === id);
        const j = i + delta;
        if (i < 0 || j < 0 || j >= doc.categories.length) return;
        const [c] = doc.categories.splice(i, 1);
        doc.categories.splice(j, 0, c);
      });
    },

    setView: (view) => set({ view }),
    setWidth: (width) => set({ width }),
    requestFit: () => set((s) => ({ fitRequest: s.fitRequest + 1 })),
    focusDay: (day) => set((s) => ({ focusRequest: { n: (s.focusRequest?.n ?? 0) + 1, day }, tab: 'timeline' })),
    setTab: (tab) => set({ tab }),
    select: (id) => set((s) => ({ selectedId: id, editing: id === s.selectedId ? s.editing : null })),

    startNew: (seed = {}) => {
      const { doc, view, width } = get();
      const today = todayDay();
      // A new event starts in the middle of what is on screen, or today.
      let day = today;
      if (view && width) {
        const mid = view.start + width / view.pxPerDay / 2;
        const ext = extentOf(doc.events, today);
        if (ext && (today < view.start || today > view.start + width / view.pxPerDay)) day = Math.round(mid);
      }
      const iso = new Date(day * 86_400_000).toISOString().slice(0, 10);
      const draft: TimelineEvent = {
        id: uid('e_'),
        title: '',
        type: 'range',
        start: iso,
        categoryId: doc.categories[0]?.id,
        ...seed,
      };
      set({ editing: { mode: 'new', draft }, selectedId: null });
    },

    startEdit: (id) => {
      const ev = get().doc.events.find((e) => e.id === id);
      if (ev) set({ editing: { mode: 'edit', draft: { ...ev, place: ev.place ? { ...ev.place } : undefined } }, selectedId: id });
    },

    cancelEdit: () => set({ editing: null }),
    openDialog: (dialog) => set({ dialog }),
    setPendingImport: (pendingImport) => set(pendingImport ? { pendingImport, dialog: 'import' } : { pendingImport }),
    setFilters: (patch) => set((s) => ({ filters: { ...s.filters, ...patch } })),
    clearFilters: () => set({ filters: defaultFilters() }),

    toggleParent: (id) =>
      set((s) => {
        const next = new Set(s.collapsedParents);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return { collapsedParents: next };
      }),

    setPrefs: (patch) => {
      const prefs = { ...get().prefs, ...patch };
      set({ prefs });
      savePrefs(prefs);
    },

    toast: (message, action) => {
      const id = toastSeq++;
      set((s) => ({ toasts: [...s.toasts.slice(-2), { id, message, action }] }));
      setTimeout(() => get().dismissToast(id), action ? 7000 : 4000);
    },

    dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  };
});

/** Events that pass the current filters, in document order. */
export function visibleEvents(doc: TimelineDoc, filters: Filters): TimelineEvent[] {
  const hidden = new Set(doc.categories.filter((c) => c.hidden).map((c) => c.id));
  const q = filters.text.trim().toLowerCase();
  return doc.events.filter((ev) => {
    if (ev.categoryId && hidden.has(ev.categoryId)) return false;
    if (!filters.types[ev.type]) return false;
    if (filters.importantOnly && !ev.important) return false;
    if (q) {
      const hay = `${ev.title} ${ev.notes ?? ''} ${ev.place?.city ?? ''} ${ev.place?.country ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function filtersActive(doc: TimelineDoc, f: Filters): boolean {
  return !!f.text.trim() || f.importantOnly || !f.types.range || !f.types.milestone || !f.types.life || doc.categories.some((c) => c.hidden);
}
