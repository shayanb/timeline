import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import type { TimelineDoc } from '../model/types';
import { ImportError, structuredToImport, type ImportResult } from './common';
import { exportJson } from './formats';
import { importAny } from './sources';

// ------------------------------------------------------------------ a timeline inside a link

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** The whole timeline, compressed, as text that fits after the # of a link. Nothing is uploaded. */
export function encodeShare(doc: TimelineDoc): string {
  return toBase64Url(deflateSync(strToU8(exportJson(doc, false)), { level: 9 }));
}

export function decodeShare(payload: string): ImportResult {
  try {
    const json = strFromU8(inflateSync(fromBase64Url(payload)));
    return structuredToImport(JSON.parse(json), 'Shared link');
  } catch (err) {
    if (err instanceof ImportError) throw err;
    throw new ImportError('This link is damaged or was cut short, so the timeline in it could not be read.');
  }
}

export function shareLink(doc: TimelineDoc, base = location.href): string {
  return base.split('#')[0] + '#d=' + encodeShare(doc);
}

export function gistLink(gistId: string, base = location.href): string {
  return base.split('#')[0] + '#gist=' + gistId;
}

/** What the part after # asks for, if anything. */
export function parseHash(hash: string): { kind: 'data'; payload: string } | { kind: 'gist'; id: string } | { kind: 'url'; url: string } | null {
  const h = hash.replace(/^#/, '');
  if (h.startsWith('d=')) return { kind: 'data', payload: h.slice(2) };
  if (h.startsWith('gist=')) {
    const id = h.slice(5);
    return /^[0-9a-f]{20,40}$/i.test(id) ? { kind: 'gist', id } : null;
  }
  if (h.startsWith('url=')) {
    try {
      const url = decodeURIComponent(h.slice(4));
      return /^https:\/\//i.test(url) ? { kind: 'url', url } : null;
    } catch {
      return null;
    }
  }
  return null;
}

// ------------------------------------------------------------------ GitHub gists and plain links

interface GistFile {
  filename: string;
  content?: string;
  truncated?: boolean;
  raw_url?: string;
}

const GIST_ID = /(?:gist\.github\.com\/(?:[^/\s]+\/)?|^)([0-9a-f]{20,40})(?:[/#?].*)?$/i;

export function gistIdFrom(input: string): string | null {
  const m = GIST_ID.exec(input.trim());
  return m ? m[1] : null;
}

async function getJson(url: string, init?: RequestInit): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new ImportError('The request did not get through. Check the connection; some embedded previews of this app also block network access.');
  }
  if (res.status === 404) throw new ImportError('Nothing was found at that address. A private file needs a link that is allowed to read it.');
  if (res.status === 401 || res.status === 403) throw new ImportError(res.headers.get('x-ratelimit-remaining') === '0' ? 'GitHub is limiting requests from this network right now. Try again in a while.' : 'GitHub refused the request. Check the token.');
  if (!res.ok) throw new ImportError(`The server answered with an error (${res.status}).`);
  return res.json();
}

export async function importGist(id: string): Promise<ImportResult> {
  const gist = (await getJson(`https://api.github.com/gists/${id}`, { headers: { Accept: 'application/vnd.github+json' } })) as { files?: Record<string, GistFile> };
  const files = Object.values(gist.files ?? {});
  const wanted = files.find((f) => /\.(json|ya?ml|csv|ics)$/i.test(f.filename)) ?? files[0];
  if (!wanted) throw new ImportError('That gist has no files.');
  let content = wanted.content ?? '';
  if (wanted.truncated && wanted.raw_url) content = await fetchText(wanted.raw_url);
  const result = importAny(content, wanted.filename);
  result.source = 'GitHub gist';
  return result;
}

async function fetchText(url: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new ImportError('That address could not be read from the browser. The site may not allow it; download the file and import it instead.');
  }
  if (!res.ok) throw new ImportError(`That address answered with an error (${res.status}).`);
  return res.text();
}

/** Imports from a gist link or id, a GitHub file link, or any address that serves a timeline file. */
export async function importFromLink(input: string): Promise<ImportResult> {
  const text = input.trim();
  const hashAt = text.indexOf('#');
  if (hashAt >= 0) {
    const parsed = parseHash(text.slice(hashAt));
    if (parsed?.kind === 'data') return decodeShare(parsed.payload);
    if (parsed?.kind === 'gist') return importGist(parsed.id);
  }
  const gist = gistIdFrom(text);
  if (gist) return importGist(gist);
  if (!/^https:\/\//i.test(text)) throw new ImportError('Paste a link that starts with https://, or a gist id.');
  // A GitHub page for a file is turned into the address of the file itself.
  const raw = text.replace(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/i, 'https://raw.githubusercontent.com/$1/$2/$3');
  const body = await fetchText(raw);
  const result = importAny(body, raw.split(/[?#]/)[0].split('/').pop() ?? '');
  result.source = 'Link';
  return result;
}

export interface PublishedGist {
  id: string;
  url: string;
}

/**
 * Saves the timeline as a secret gist (reachable only by its link) or updates one made earlier.
 * The token goes to api.github.com and nowhere else.
 */
export async function publishGist(doc: TimelineDoc, token: string, existingId?: string): Promise<PublishedGist> {
  const body = JSON.stringify({
    description: `Timeline: ${doc.title}`,
    public: false,
    files: { 'timeline.json': { content: exportJson(doc) } },
  });
  const headers = { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token.trim()}`, 'Content-Type': 'application/json' };
  let data: { id?: string; html_url?: string };
  try {
    data = (await getJson(existingId ? `https://api.github.com/gists/${existingId}` : 'https://api.github.com/gists', { method: existingId ? 'PATCH' : 'POST', headers, body })) as typeof data;
  } catch (err) {
    // The gist may have been deleted on GitHub: make a new one.
    if (existingId && err instanceof ImportError && /Nothing was found/.test(err.message)) return publishGist(doc, token);
    throw err;
  }
  if (!data.id) throw new ImportError('GitHub did not return a gist.');
  return { id: data.id, url: data.html_url ?? `https://gist.github.com/${data.id}` };
}
