import { useState } from 'react';
import { Copy, FileJson, FileSpreadsheet, FileText, Image as ImageIcon, Link2, Share, TriangleAlert } from 'lucide-react';
import { ImportError } from '../io/common';
import { exportCsv, exportJson, exportYaml } from '../io/formats';
import { inHostFrame, safeFilename, saveFile } from '../io/save';
import { gistLink, publishGist, shareLink } from '../io/share';
import { useStore, visibleEvents } from '../store/store';
import { DARK, LIGHT, type Theme } from '../timeline/theme';
import { Modal, Segmented, copyText } from './ui';

/** The phone's share sheet takes files only in some browsers; ask before offering it. */
const canSharePicture = (() => {
  try {
    return typeof navigator !== 'undefined' && !!navigator.canShare && !inHostFrame() && navigator.canShare({ files: [new File([''], 'timeline.png', { type: 'image/png' })] });
  } catch {
    return false;
  }
})();
const canCopyPicture = typeof navigator !== 'undefined' && !!navigator.clipboard?.write && typeof ClipboardItem !== 'undefined' && !inHostFrame();

/** Export files and pictures, and share by link or gist. Everything here happens on the device unless a gist is published. */
export function ShareDialog({ onClose, theme }: { onClose: () => void; theme: Theme }) {
  const doc = useStore((s) => s.doc);
  const filters = useStore((s) => s.filters);
  const view = useStore((s) => s.view);
  const width = useStore((s) => s.width);
  const prefs = useStore((s) => s.prefs);
  const { setPrefs, toast } = useStore.getState();
  const hosted = inHostFrame();

  const [fallback, setFallback] = useState<{ name: string; text: string } | null>(null);
  const [scope, setScope] = useState<'all' | 'view'>('all');
  const [look, setLook] = useState<'light' | 'dark'>(theme.name);
  const [shape, setShape] = useState<'wide' | 'tall'>('wide');
  const [busy, setBusy] = useState('');
  const [link, setLink] = useState('');
  const [token, setToken] = useState(prefs.githubToken ?? '');
  const [gist, setGist] = useState<{ id: string; url: string } | null>(prefs.gists?.[doc.id] ? { id: prefs.gists[doc.id], url: `https://gist.github.com/${prefs.gists[doc.id]}` } : null);
  const [error, setError] = useState('');

  const saveText = async (ext: string, mime: string, make: () => string) => {
    const text = make();
    const name = safeFilename(doc.title, ext);
    const outcome = await saveFile(name, text, mime);
    if (outcome === 'saved') {
      toast(`Saved ${name}.`);
      // JSON and YAML hold everything, so they count as a backup.
      if (ext === 'json' || ext === 'yaml') useStore.getState().noteBackup();
    } else if (outcome === 'failed') setFallback({ name, text });
  };

  const pictureOptions = () => ({
    doc,
    events: visibleEvents(doc, filters),
    theme: look === 'dark' ? DARK : LIGHT,
    view: scope === 'view' && view && width ? { ...view, width } : undefined,
    // Wide suits a screen or a slide; tall reads better on a phone and in a feed.
    width: shape === 'tall' ? 760 : Math.max(width, 1400),
  });

  /** Hands the PNG to the phone's share sheet, or puts it on the clipboard. */
  const sendPicture = async (how: 'share' | 'copy') => {
    setBusy(how);
    setError('');
    try {
      const { timelinePng } = await import('../io/image');
      const blob = await timelinePng(pictureOptions());
      if (how === 'share') {
        const file = new File([blob], safeFilename(doc.title, 'png'), { type: 'image/png' });
        await navigator.share({ files: [file], title: doc.title });
      } else {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        toast('Picture copied.');
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') setError(how === 'share' ? 'This browser did not allow sharing the picture. Save the PNG and share that.' : 'This browser did not allow copying the picture. Save the PNG.');
    } finally {
      setBusy('');
    }
  };

  const savePicture = async (kind: 'png' | 'svg') => {
    setBusy(kind);
    setError('');
    try {
      const { timelinePng, timelineSvg } = await import('../io/image');
      const opts = pictureOptions();
      const name = safeFilename(doc.title, kind);
      const data = kind === 'png' ? await timelinePng(opts) : timelineSvg(opts).svg;
      const outcome = await saveFile(name, data, kind === 'png' ? 'image/png' : 'image/svg+xml');
      if (outcome === 'saved') toast(`Saved ${name}.`);
      else if (outcome === 'failed') setError('The picture was made, but this browser did not allow saving it here.');
    } catch (err) {
      setError((err as Error).message || 'The picture could not be made.');
    } finally {
      setBusy('');
    }
  };

  const publish = async () => {
    setBusy('gist');
    setError('');
    try {
      const made = await publishGist(doc, token, gist?.id);
      setGist(made);
      setPrefs({ githubToken: token.trim(), gists: { ...(prefs.gists ?? {}), [doc.id]: made.id } });
      toast(gist ? 'Gist updated.' : 'Secret gist created.');
    } catch (err) {
      setError(err instanceof ImportError ? err.message : 'Publishing failed.');
    } finally {
      setBusy('');
    }
  };

  const copy = async (text: string, what: string) => {
    if (await copyText(text)) toast(`${what} copied.`);
    else setFallback({ name: what, text });
  };

  return (
    <Modal title="Share and export" onClose={onClose} wide>
      <section className="share-section">
        <h3>Save a file</h3>
        <p className="muted">A file is your backup and the way to move a timeline to another device. JSON and YAML keep everything; CSV opens in a spreadsheet and in the old app.</p>
        <div className="btn-row">
          <button type="button" className="btn" onClick={() => saveText('json', 'application/json', () => exportJson(doc))}><FileJson size={15} /> JSON</button>
          <button type="button" className="btn" onClick={() => saveText('yaml', 'text/yaml', () => exportYaml(doc))}><FileText size={15} /> YAML</button>
          <button type="button" className="btn" onClick={() => saveText('csv', 'text/csv', () => exportCsv(doc))}><FileSpreadsheet size={15} /> CSV</button>
        </div>
        {fallback && (
          <div className="fallback">
            <p className="note"><TriangleAlert size={14} /> A download wasn't possible here. Copy the text and save it as <strong>{fallback.name}</strong>.</p>
            <textarea className="paste" rows={5} readOnly value={fallback.text} onFocus={(e) => e.target.select()} aria-label={`Contents of ${fallback.name}`} />
            <button type="button" className="btn" onClick={async () => (await copyText(fallback.text)) && toast('Copied.')}>Copy</button>
          </div>
        )}
      </section>

      <section className="share-section">
        <h3>Picture</h3>
        <div className="option-row">
          <Segmented label="What to draw" value={scope} onChange={setScope} options={[{ value: 'all', label: 'Whole timeline' }, { value: 'view', label: 'What is on screen' }]} />
          <Segmented label="Colours" value={look} onChange={setLook} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
          {scope === 'all' && <Segmented label="Shape" value={shape} onChange={setShape} options={[{ value: 'wide', label: 'Wide' }, { value: 'tall', label: 'Tall' }]} />}
        </div>
        <div className="btn-row">
          <button type="button" className="btn" disabled={!!busy} onClick={() => savePicture('png')}><ImageIcon size={15} /> {busy === 'png' ? 'Drawing…' : 'PNG'}</button>
          <button type="button" className="btn" disabled={!!busy} onClick={() => savePicture('svg')}><ImageIcon size={15} /> {busy === 'svg' ? 'Drawing…' : 'SVG'}</button>
          {canSharePicture && <button type="button" className="btn" disabled={!!busy} onClick={() => sendPicture('share')}><Share size={15} /> {busy === 'share' ? 'Drawing…' : 'Share picture'}</button>}
          {canCopyPicture && <button type="button" className="btn" disabled={!!busy} onClick={() => sendPicture('copy')}><Copy size={15} /> {busy === 'copy' ? 'Drawing…' : 'Copy picture'}</button>}
        </div>
        <p className="muted">The picture has the title, the years and the counts on it. Hidden categories and filtered-out events are left out.</p>
      </section>

      <section className="share-section">
        <h3>Link with the timeline inside</h3>
        <p className="muted">The whole timeline is packed into the link itself. Nothing is uploaded, and anyone who gets the link can read all of it.</p>
        {hosted ? (
          <p className="note"><TriangleAlert size={14} /> Links need the app on its own address, so they are switched off in this preview.</p>
        ) : link ? (
          <>
            <div className="inline">
              <input type="text" readOnly value={link} aria-label="Share link" onFocus={(e) => e.target.select()} />
              <button type="button" className="btn primary" onClick={() => copy(link, 'Link')}>Copy</button>
            </div>
            <p className="muted">{link.length.toLocaleString()} characters.{link.length > 6000 ? ' Some chat and mail apps cut links this long; a gist link is shorter.' : ''}</p>
          </>
        ) : (
          <button type="button" className="btn" onClick={() => setLink(shareLink(doc))}><Link2 size={15} /> Make a link</button>
        )}
      </section>

      <section className="share-section">
        <h3>GitHub gist</h3>
        <p className="muted">Saves the timeline as a secret gist on your GitHub account and gives a short link that opens it here. A secret gist is not listed anywhere, but anyone with its link can read it.</p>
        <div className="inline">
          <input type="password" autoComplete="off" placeholder="GitHub token with the gist permission" aria-label="GitHub token" value={token} onChange={(e) => setToken(e.target.value)} />
          <button type="button" className="btn" disabled={!token.trim() || !!busy} onClick={publish}>{busy === 'gist' ? 'Publishing…' : gist ? 'Update the gist' : 'Publish'}</button>
        </div>
        <p className="muted">The token is kept in this browser and sent only to api.github.com.</p>
        {gist && (
          <div className="inline">
            <input type="text" readOnly value={hosted ? gist.url : gistLink(gist.id)} aria-label="Gist link" onFocus={(e) => e.target.select()} />
            <button type="button" className="btn primary" onClick={() => copy(hosted ? gist.url : gistLink(gist.id), 'Link')}>Copy</button>
            <a className="btn" href={gist.url} target="_blank" rel="noopener noreferrer">Open gist</a>
          </div>
        )}
      </section>
      {error && <p className="error" role="alert"><TriangleAlert size={15} /> {error}</p>}
    </Modal>
  );
}
