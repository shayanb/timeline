import type { TimelineDoc } from '../model/types';
import { exportJson, exportYaml } from './formats';
import { inHostFrame } from './save';

/**
 * Keeps a timeline in a real file on disk, next to the copy in the browser.
 *
 * Browsers that have the File System Access API (Chrome and Edge on a computer) can hand the
 * app a file it may write again later. The handle is remembered per timeline in IndexedDB;
 * the browser asks for permission again after a restart, which needs a click.
 * Other browsers have no such thing, and the app falls back to backup downloads.
 */

export type LinkStatus =
  | 'saved'
  | 'saving'
  /** The browser wants a click before it lets the app write again. */
  | 'needs-permission'
  /** Someone or something else changed the file since the app last wrote it. */
  | 'changed'
  | 'error';

export interface FileLink {
  name: string;
  status: LinkStatus;
  /** When the app last wrote the file, as a time in milliseconds. */
  savedAt?: number;
}

type Permission = 'granted' | 'prompt' | 'denied';

/** The parts of a file handle the app uses. Tests pass a stand-in with the same shape. */
export interface FileHandleLike {
  name: string;
  getFile(): Promise<{ lastModified: number; text(): Promise<string> }>;
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
  queryPermission?(opts: { mode: 'readwrite' }): Promise<Permission>;
  requestPermission?(opts: { mode: 'readwrite' }): Promise<Permission>;
}

interface Stored {
  handle: FileHandleLike;
  /** The file's modified time right after the app's last write. */
  stamp: number;
}

interface Pickers {
  showSaveFilePicker?: (opts: unknown) => Promise<FileHandleLike>;
  showOpenFilePicker?: (opts: unknown) => Promise<FileHandleLike[]>;
}

const pickers = (): Pickers => globalThis as unknown as Pickers;

export function fileAccessSupported(): boolean {
  return typeof pickers().showSaveFilePicker === 'function' && !inHostFrame();
}

// ---------------------------------------------------------------- where handles are kept

const DB = 'timeline-v2';
const STORE = 'files';
const fallback = new Map<string, Stored>();

function db(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  const d = await db();
  if (!d) return undefined;
  return new Promise((resolve) => {
    try {
      const req = work(d.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

async function getStored(docId: string): Promise<Stored | null> {
  const mem = fallback.get(docId);
  if (mem) return mem;
  const found = (await run('readonly', (s) => s.get(docId) as IDBRequest<Stored | undefined>)) ?? null;
  if (found) fallback.set(docId, found);
  return found;
}

async function putStored(docId: string, value: Stored): Promise<void> {
  fallback.set(docId, value);
  await run('readwrite', (s) => s.put(value, docId));
}

async function removeStored(docId: string): Promise<void> {
  fallback.delete(docId);
  await run('readwrite', (s) => s.delete(docId));
}

// ---------------------------------------------------------------- reading and writing

const isYaml = (name: string) => /\.ya?ml$/i.test(name);

/** The file's text for this document: YAML when the file is named so, JSON otherwise. */
export function serializeFor(name: string, doc: TimelineDoc): string {
  return isYaml(name) ? exportYaml(doc) : exportJson(doc);
}

async function permission(handle: FileHandleLike): Promise<Permission> {
  try {
    return handle.queryPermission ? await handle.queryPermission({ mode: 'readwrite' }) : 'granted';
  } catch {
    return 'denied';
  }
}

async function changedOutside(stored: Stored): Promise<boolean> {
  const file = await stored.handle.getFile();
  // Two seconds of slack: some file systems round the time.
  return file.lastModified > stored.stamp + 2000;
}

const FILE_TYPES = [
  { description: 'Timeline (JSON)', accept: { 'application/json': ['.json'] } },
  { description: 'Timeline (YAML)', accept: { 'text/yaml': ['.yaml', '.yml'] } },
];

const cancelled = (err: unknown) => (err as { name?: string })?.name === 'AbortError';

/** What the app knows about this timeline's file, without asking the person anything. */
export async function linkState(docId: string): Promise<FileLink | null> {
  const stored = await getStored(docId);
  if (!stored) return null;
  const name = stored.handle.name;
  if ((await permission(stored.handle)) !== 'granted') return { name, status: 'needs-permission' };
  try {
    return { name, status: (await changedOutside(stored)) ? 'changed' : 'saved', savedAt: stored.stamp };
  } catch {
    return { name, status: 'error' };
  }
}

/** Writes the document to a handle and remembers it for this timeline. */
export async function attach(doc: TimelineDoc, handle: FileHandleLike): Promise<FileLink> {
  await putStored(doc.id, { handle, stamp: 0 });
  return writeLinked(doc, { force: true });
}

/** Remembers a handle whose file already holds this document (it was just read from it). */
export async function adopt(docId: string, handle: FileHandleLike): Promise<FileLink> {
  const file = await handle.getFile();
  await putStored(docId, { handle, stamp: file.lastModified });
  return { name: handle.name, status: 'saved', savedAt: file.lastModified };
}

/** Asks where to save, then writes there. Null when the person closes the picker. */
export async function pickNewFile(doc: TimelineDoc, suggestedName: string): Promise<FileLink | null> {
  const show = pickers().showSaveFilePicker;
  if (!show) return null;
  try {
    const handle = await show({ suggestedName, types: FILE_TYPES });
    return await attach(doc, handle);
  } catch (err) {
    if (cancelled(err)) return null;
    throw err;
  }
}

/** Asks for an existing file and returns it with its text. Null when the person closes the picker. */
export async function pickExistingFile(): Promise<{ handle: FileHandleLike; name: string; text: string } | null> {
  const show = pickers().showOpenFilePicker;
  if (!show) return null;
  try {
    const [handle] = await show({ types: FILE_TYPES, multiple: false });
    if (!handle) return null;
    const file = await handle.getFile();
    return { handle, name: handle.name, text: await file.text() };
  } catch (err) {
    if (cancelled(err)) return null;
    throw err;
  }
}

/**
 * Writes the document to its file. It will not write over a file that changed outside the
 * app unless `force` says the person chose to.
 */
export async function writeLinked(doc: TimelineDoc, opts: { force?: boolean } = {}): Promise<FileLink> {
  const stored = await getStored(doc.id);
  if (!stored) throw new Error('This timeline has no file.');
  const name = stored.handle.name;
  if ((await permission(stored.handle)) !== 'granted') return { name, status: 'needs-permission' };
  try {
    if (!opts.force && stored.stamp && (await changedOutside(stored))) return { name, status: 'changed', savedAt: stored.stamp };
    const out = await stored.handle.createWritable();
    await out.write(serializeFor(name, doc));
    await out.close();
    const stamp = (await stored.handle.getFile()).lastModified;
    await putStored(doc.id, { handle: stored.handle, stamp });
    return { name, status: 'saved', savedAt: stamp };
  } catch {
    return { name, status: 'error' };
  }
}

/** Asks the browser to let the app write the file again. Must be called from a click. */
export async function reconnect(docId: string): Promise<boolean> {
  const stored = await getStored(docId);
  if (!stored) return false;
  try {
    const answer = stored.handle.requestPermission ? await stored.handle.requestPermission({ mode: 'readwrite' }) : 'granted';
    return answer === 'granted';
  } catch {
    return false;
  }
}

/** The file's current text, for loading changes made outside the app. */
export async function readLinked(docId: string): Promise<{ name: string; text: string } | null> {
  const stored = await getStored(docId);
  if (!stored) return null;
  const file = await stored.handle.getFile();
  const text = await file.text();
  await putStored(docId, { handle: stored.handle, stamp: file.lastModified });
  return { name: stored.handle.name, text };
}

/** Forgets the file. The file itself stays where it is. */
export async function unlink(docId: string): Promise<void> {
  await removeStored(docId);
}

/** For tests. */
export function forgetAllLinks(): void {
  fallback.clear();
}
