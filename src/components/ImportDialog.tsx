import { useMemo, useRef, useState } from 'react';
import { ClipboardPaste, FileUp, Link2, MapPin, Sparkles, Briefcase, TriangleAlert } from 'lucide-react';
import { aiPrompt } from '../io/aiPrompt';
import { ImportError, isDuplicate, type ImportResult } from '../io/common';
import { importFromLink } from '../io/share';
import { importAny, importFile } from '../io/sources';
import { inHostFrame } from '../io/save';
import { formatRange, startDay } from '../model/dates';
import { useStore } from '../store/store';
import { Modal, Segmented, copyText } from './ui';

type Source = 'file' | 'paste' | 'link' | 'linkedin' | 'maps' | 'ai';
type Mode = 'merge' | 'replace' | 'new';

const SOURCES: Array<{ value: Source; label: string; icon: React.ReactNode }> = [
  { value: 'file', label: 'File', icon: <FileUp size={15} /> },
  { value: 'paste', label: 'Paste', icon: <ClipboardPaste size={15} /> },
  { value: 'link', label: 'Link', icon: <Link2 size={15} /> },
  { value: 'linkedin', label: 'LinkedIn', icon: <Briefcase size={15} /> },
  { value: 'maps', label: 'Maps', icon: <MapPin size={15} /> },
  { value: 'ai', label: 'AI', icon: <Sparkles size={15} /> },
];

const ACCEPT = '.yaml,.yml,.json,.csv,.tsv,.ics,.txt,.zip,application/zip,text/calendar,text/csv,application/json';

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const pending = useStore((s) => s.pendingImport);
  const doc = useStore((s) => s.doc);
  const [source, setSource] = useState<Source>('file');
  const [result, setResult] = useState<ImportResult | null>(pending);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [link, setLink] = useState('');
  const [over, setOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const close = () => {
    useStore.getState().setPendingImport(null);
    onClose();
  };

  const run = async (work: () => Promise<ImportResult> | ImportResult) => {
    setError('');
    setBusy(true);
    try {
      const r = await work();
      if (!r.events.length) throw new ImportError(r.warnings[0] ?? 'No events were found.');
      setResult(r);
    } catch (err) {
      setError(err instanceof ImportError ? err.message : `That could not be read: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const onFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (file) void run(() => importFile(file));
  };

  if (result) return <Review result={result} hasEvents={doc.events.length > 0} onBack={() => { setResult(null); useStore.getState().setPendingImport(null); }} onClose={close} />;

  const dropZone = (hint: string) => (
    <div
      className={'drop' + (over ? ' over' : '')}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); onFiles(e.dataTransfer.files); }}
    >
      <FileUp size={22} aria-hidden="true" />
      <p><strong>Drop a file here</strong> or</p>
      <button type="button" className="btn primary" onClick={() => fileRef.current?.click()} disabled={busy}>Choose a file</button>
      <input ref={fileRef} type="file" accept={ACCEPT} hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
      <p className="muted">{hint}</p>
    </div>
  );

  return (
    <Modal title="Import" onClose={close} wide>
      <Segmented label="Import from" value={source} options={SOURCES} onChange={(v) => { setSource(v); setError(''); }} />
      <div className="import-body">
        {source === 'file' && (
          <>
            {dropZone('YAML, CSV or JSON timelines (files from the old Timeline app work), calendar .ics files, JSON Resume, a LinkedIn export ZIP, or a Google Maps Timeline export.')}
            <p className="muted">The file is read on this device. You choose what to add on the next step.</p>
          </>
        )}
        {source === 'paste' && (
          <>
            <textarea
              className="paste"
              rows={9}
              aria-label="Text to import"
              placeholder={'Paste YAML, CSV, JSON or calendar data, or plain lines such as:\n\n2014 – 2018: Product designer at SoundCloud\nFeb 2018 – present: Living in Lisbon\nWedding (15 June 2019)'}
              value={text}
              onChange={(e) => setText(e.target.value)}
              data-autofocus
            />
            <div className="inline">
              <button type="button" className="btn primary" disabled={!text.trim() || busy} onClick={() => run(() => importAny(text))}>Read it</button>
              <span className="muted">Plain lines need a date at the start or the end.</span>
            </div>
          </>
        )}
        {source === 'link' && (
          <>
            <p>Paste a link to a GitHub gist, a file on GitHub, a shared timeline link, or any https address that serves a timeline file.</p>
            <form className="inline" onSubmit={(e) => { e.preventDefault(); if (link.trim()) void run(() => importFromLink(link)); }}>
              <input type="url" inputMode="url" aria-label="Link" placeholder="https://gist.github.com/…" value={link} onChange={(e) => setLink(e.target.value)} data-autofocus />
              <button type="submit" className="btn primary" disabled={!link.trim() || busy}>{busy ? 'Fetching…' : 'Fetch'}</button>
            </form>
            {inHostFrame() && <p className="note"><TriangleAlert size={14} /> This preview can't reach other sites, so links only work in the app on its own address. A shared timeline link still works here.</p>}
          </>
        )}
        {source === 'linkedin' && (
          <>
            <ol className="steps">
              <li>On LinkedIn, open <strong>Settings</strong>, then <strong>Data privacy</strong>, then <strong>Get a copy of your data</strong>.</li>
              <li>Pick the parts you want (Positions and Education are enough for a career timeline) or the full archive, and request it.</li>
              <li>LinkedIn emails a download link, usually within minutes for a small request.</li>
              <li>Drop the ZIP below. A single file from it, such as Positions.csv, works too.</li>
            </ol>
            {dropZone('Jobs, education, certifications, projects, volunteering, honors and publications become events. Nothing leaves this device.')}
          </>
        )}
        {source === 'maps' && (
          <>
            <ol className="steps">
              <li>In the Google Maps app, open <strong>Settings</strong>, then <strong>Personal content</strong>, then <strong>Export Timeline data</strong>, and save the file.</li>
              <li>Older histories come from Google Takeout instead, as a ZIP with a <strong>Semantic Location History</strong> folder. That ZIP works here too.</li>
              <li>Drop the file below.</li>
            </ol>
            {dropZone('Your location history becomes stays: one period for each run of days in a country. The file is read on this device and nothing is sent anywhere.')}
            <p className="muted">This reader was built from the published file formats and has not been tried on a real export yet. Look over the stays on the next step before adding them.</p>
          </>
        )}
        {source === 'ai' && <AiHelp categories={doc.categories.map((c) => c.name)} onPaste={() => setSource('paste')} />}
        {error && <p className="error" role="alert"><TriangleAlert size={15} /> {error}</p>}
      </div>
    </Modal>
  );
}

function AiHelp({ categories, onPaste }: { categories: string[]; onPaste: () => void }) {
  const prompt = useMemo(() => aiPrompt(categories), [categories]);
  const [copied, setCopied] = useState(false);
  return (
    <>
      <ol className="steps">
        <li>Copy the prompt and paste it into any AI chat, with your story at the end: a CV, notes, or a few paragraphs in any language.</li>
        <li>Copy the CSV it answers with.</li>
        <li>Come back and <button type="button" className="link" onClick={onPaste}>paste it here</button>. You review everything before it is added.</li>
      </ol>
      <textarea className="paste prompt" rows={8} readOnly value={prompt} aria-label="Prompt for an AI chat" onFocus={(e) => e.target.select()} />
      <div className="inline">
        <button type="button" className="btn primary" onClick={async () => setCopied(await copyText(prompt))}>{copied ? 'Copied' : 'Copy the prompt'}</button>
        <span className="muted">This app sends nothing to an AI itself; what you share with one is up to you.</span>
      </div>
    </>
  );
}

function Review({ result, hasEvents, onBack, onClose }: { result: ImportResult; hasEvents: boolean; onBack: () => void; onClose: () => void }) {
  const doc = useStore((s) => s.doc);
  const isSample = doc.id === 't_sample';
  const dupes = useMemo(() => new Set(result.events.filter((e) => isDuplicate(doc, e)).map((e) => e.id)), [result, doc]);
  const [mode, setMode] = useState<Mode>(!hasEvents ? 'replace' : isSample ? 'new' : 'merge');
  const [picked, setPicked] = useState<Set<string>>(() => new Set(result.events.map((e) => e.id)));
  const [showWarnings, setShowWarnings] = useState(false);

  const sorted = useMemo(() => result.events.slice().sort((a, b) => startDay(a.start) - startDay(b.start)), [result]);
  const catName = (id?: string) => result.categories.find((c) => c.id === id)?.name ?? 'Other';
  const catColor = (id?: string) => result.categories.find((c) => c.id === id)?.color ?? '#7b8494';
  const effective = mode === 'merge' ? [...picked].filter((id) => !dupes.has(id)).length : picked.size;

  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const apply = () => {
    useStore.getState().applyImport(result, mode, picked);
    useStore.getState().setPendingImport(null);
    onClose();
  };

  return (
    <Modal
      title="Review the import"
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className="btn primary" disabled={!effective} onClick={apply}>
            {mode === 'new' ? `Open ${effective} events as a new timeline` : mode === 'replace' ? `Replace with ${effective} events` : `Add ${effective} events`}
          </button>
          <button type="button" className="btn" onClick={onBack}>Back</button>
        </>
      }
    >
      <p>
        Found <strong>{result.events.length} events</strong> in {result.categories.length} {result.categories.length === 1 ? 'category' : 'categories'} from {result.source}
        {result.title ? ` (“${result.title}”)` : ''}.
      </p>
      {result.warnings.length > 0 && (
        <div className="note">
          <TriangleAlert size={14} /> {result.warnings.length === 1 ? result.warnings[0] : `${result.warnings.length} things could not be read as written.`}{' '}
          {result.warnings.length > 1 && <button type="button" className="link" onClick={() => setShowWarnings((v) => !v)}>{showWarnings ? 'Hide' : 'Show'}</button>}
          {showWarnings && <ul>{result.warnings.slice(0, 40).map((w, i) => <li key={i}>{w}</li>)}</ul>}
        </div>
      )}
      <div className="modes" role="radiogroup" aria-label="What to do with them">
        <span className="field-label">What to do with them</span>
        {hasEvents && (
          <label className="check"><input type="radio" name="mode" checked={mode === 'merge'} onChange={() => setMode('merge')} /> Add to “{doc.title}”{dupes.size ? `, skipping ${dupes.size} already there` : ''}</label>
        )}
        <label className="check"><input type="radio" name="mode" checked={mode === 'new'} onChange={() => setMode('new')} /> Open as a new timeline</label>
        <label className="check"><input type="radio" name="mode" checked={mode === 'replace'} onChange={() => setMode('replace')} /> {hasEvents ? `Replace the events in “${doc.title}”` : `Put them in “${doc.title}”`}</label>
      </div>
      <div className="review-head">
        <span>{picked.size} of {result.events.length} selected</span>
        <button type="button" className="link" onClick={() => setPicked(new Set(result.events.map((e) => e.id)))}>All</button>
        <button type="button" className="link" onClick={() => setPicked(new Set())}>None</button>
      </div>
      <ul className="review">
        {sorted.map((ev) => {
          const dup = mode === 'merge' && dupes.has(ev.id);
          return (
            <li key={ev.id} className={dup ? 'dup' : ''}>
              <label>
                <input type="checkbox" checked={picked.has(ev.id) && !dup} disabled={dup} onChange={() => toggle(ev.id)} />
                <i style={{ background: ev.color ?? catColor(ev.categoryId) }} />
                <span className="review-title">{ev.title}</span>
                <span className="review-sub">
                  {formatRange(ev.start, ev.type === 'range' ? ev.end : undefined)} · {catName(ev.categoryId)}
                  {dup ? ' · already there' : ''}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
