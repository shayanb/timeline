import { repairDoc } from '../model/doc';
import type { TimelineDoc } from '../model/types';

/**
 * Timelines live in this browser's localStorage. Every call is guarded: storage can be
 * missing, full or blocked (private windows, embedded frames), and the app must still run.
 */
const PREFIX = 'timeline:v2:';
const INDEX = PREFIX + 'index';
const PREFS = PREFIX + 'prefs';

export interface LibraryEntry {
  id: string;
  title: string;
  updatedAt: string;
  count: number;
}

export interface Index {
  current: string | null;
  items: LibraryEntry[];
}

export interface Prefs {
  theme: 'system' | 'light' | 'dark';
  /** GitHub token for publishing gists. Kept only in this browser. */
  githubToken?: string;
  sampleDismissed?: boolean;
  /** Gist made for each timeline, so publishing again updates it. */
  gists?: Record<string, string>;
  /** Per timeline: when a full copy last left the browser, and how many changes were made since. */
  backups?: Record<string, BackupState>;
}

export interface BackupState {
  at?: string;
  changes: number;
  /** The change count at which the person last said "later" to the reminder. */
  snoozedAt?: number;
}

let memory: Record<string, string> | null = null;

function storage(): Storage | null {
  try {
    const s = globalThis.localStorage;
    if (!s) return null;
    const probe = PREFIX + 'probe';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

function read(key: string): string | null {
  const s = storage();
  if (s) {
    try {
      return s.getItem(key);
    } catch {
      /* fall through */
    }
  }
  return memory?.[key] ?? null;
}

/** Returns false when the value could not be stored durably. */
function write(key: string, value: string): boolean {
  const s = storage();
  if (s) {
    try {
      s.setItem(key, value);
      return true;
    } catch {
      /* quota or blocked: keep it in memory so the session still works */
    }
  }
  (memory ??= {})[key] = value;
  return false;
}

function remove(key: string): void {
  try {
    storage()?.removeItem(key);
  } catch {
    /* ignore */
  }
  if (memory) delete memory[key];
}

export function storageAvailable(): boolean {
  return storage() !== null;
}

export function loadIndex(): Index {
  try {
    const raw = read(INDEX);
    if (raw) {
      const idx = JSON.parse(raw) as Index;
      if (idx && Array.isArray(idx.items)) return idx;
    }
  } catch {
    /* a broken index is rebuilt below */
  }
  return { current: null, items: [] };
}

export function saveIndex(index: Index): boolean {
  return write(INDEX, JSON.stringify(index));
}

export function loadDoc(id: string): TimelineDoc | null {
  try {
    const raw = read(PREFIX + 'doc:' + id);
    if (!raw) return null;
    const doc = JSON.parse(raw) as TimelineDoc;
    if (!doc || !Array.isArray(doc.events)) return null;
    doc.format = 'timeline';
    doc.version = 2;
    doc.id = id;
    repairDoc(doc);
    return doc;
  } catch {
    return null;
  }
}

export function saveDoc(doc: TimelineDoc): boolean {
  return write(PREFIX + 'doc:' + doc.id, JSON.stringify(doc));
}

export function deleteDoc(id: string): void {
  remove(PREFIX + 'doc:' + id);
}

export function loadPrefs(): Prefs {
  try {
    const raw = read(PREFS);
    if (raw) return { theme: 'system', ...(JSON.parse(raw) as Partial<Prefs>) };
  } catch {
    /* defaults */
  }
  return { theme: 'system' };
}

export function savePrefs(prefs: Prefs): void {
  write(PREFS, JSON.stringify(prefs));
}

export function entryOf(doc: TimelineDoc): LibraryEntry {
  return { id: doc.id, title: doc.title, updatedAt: doc.updatedAt, count: doc.events.length };
}
