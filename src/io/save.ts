/**
 * Hands a file to the person. In a normal browser tab that is a download. Inside a hosted
 * preview frame downloads go through the host's own save call, when it offers one.
 */
export type SaveOutcome = 'saved' | 'declined' | 'failed';

interface HostDownloads {
  save(req: { filename: string; data: string | Blob }): Promise<{ status: string }>;
}

function hostDownloads(): Promise<HostDownloads | null> {
  const host = (globalThis as { claude?: { use?: (name: string) => Promise<unknown> } }).claude;
  if (!host?.use) return Promise.resolve(null);
  // The host may take a long time to say no; don't keep the person waiting for it.
  return Promise.race([
    host.use('downloads').then((d) => (d as HostDownloads | null) ?? null).catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
  ]);
}

/** True when the page runs inside a host frame, where ordinary downloads and network requests are blocked. */
export function inHostFrame(): boolean {
  return typeof (globalThis as { claude?: { use?: unknown } }).claude?.use === 'function';
}

export async function saveFile(filename: string, data: string | Blob, mime = 'text/plain'): Promise<SaveOutcome> {
  if (inHostFrame()) {
    const downloads = await hostDownloads();
    if (!downloads) return 'failed';
    try {
      await downloads.save({ filename, data });
      return 'saved';
    } catch (err) {
      return (err as { code?: string })?.code === 'declined' ? 'declined' : 'failed';
    }
  }
  try {
    const blob = typeof data === 'string' ? new Blob([data], { type: mime + ';charset=utf-8' }) : data;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return 'saved';
  } catch {
    return 'failed';
  }
}

export function safeFilename(title: string, ext: string): string {
  const base = title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').toLowerCase();
  return `${base || 'timeline'}.${ext}`;
}
