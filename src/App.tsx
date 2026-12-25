import { Component, Suspense, lazy, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { CategoriesDialog, LibraryDialog, SettingsDialog, ShortcutsDialog } from './components/Dialogs';
import { EventPanel } from './components/EventPanel';
import { ImportDialog } from './components/ImportDialog';
import { ListView } from './components/ListView';
import { ShareDialog } from './components/ShareDialog';
import { Toolbar } from './components/Toolbar';
import { TopBar } from './components/TopBar';
import { StorageDialog, downloadBackup, useBackupDue } from './components/StorageDialog';
import { Toasts, copyText, useNarrow } from './components/ui';
import { fileAccessSupported } from './io/fileLink';
import { ImportError } from './io/common';
import { exportJson } from './io/formats';
import { decodeShare, importFromLink, importGist, parseHash } from './io/share';
import { importFile } from './io/sources';
import { useStore } from './store/store';
import { TimelineView } from './timeline/TimelineView';
import { DARK, LIGHT, applyTheme } from './timeline/theme';

const Places = lazy(() => import('./insights/Places'));

function useSystemDark(): boolean {
  const get = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const [dark, setDark] = useState(get);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = () => setDark(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return dark;
}

/** Shortcuts that work on every tab. */
function GlobalKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState();
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
      const mod = e.metaKey || e.ctrlKey;
      if (s.dialog) return; // dialogs handle their own keys
      if (e.key === 'Escape') {
        // Esc closes the form even from inside one of its fields.
        if (s.editing) s.cancelEdit();
        else if (s.selectedId && !typing) s.select(null);
        return;
      }
      if (typing) return;
      const key = e.key.toLowerCase();
      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
      } else if (mod && key === 'y') {
        e.preventDefault();
        s.redo();
      } else if (!mod && !e.altKey && !s.editing && key === 'n') {
        e.preventDefault();
        s.startNew();
      } else if (!mod && !e.altKey && !s.editing && e.key === '/') {
        e.preventDefault();
        document.getElementById('search-box')?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return null;
}

/**
 * If drawing a timeline ever fails, the rest of the app must stay usable:
 * the data can be copied out and another timeline opened.
 */
class DrawingBoundary extends Component<{ children: ReactNode; resetKey: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.failed) this.setState({ failed: false });
  }
  render() {
    if (!this.state.failed) return this.props.children;
    const store = useStore.getState();
    return (
      <div className="empty" role="alert">
        <h2>This timeline could not be drawn</h2>
        <p>Something in its data is not what the app expects. Your other timelines are fine, and this one's data can be copied out.</p>
        <div className="btn-row center">
          <button type="button" className="btn primary" onClick={() => this.setState({ failed: false })}>Try again</button>
          <button type="button" className="btn" onClick={() => store.openDialog('library')}>Open another timeline</button>
          <button type="button" className="btn" onClick={async () => (await copyText(exportJson(store.doc))) && store.toast('Copied the timeline as JSON.')}>Copy its data</button>
        </div>
      </div>
    );
  }
}

export function App() {
  const tab = useStore((s) => s.tab);
  const dialog = useStore((s) => s.dialog);
  const pref = useStore((s) => s.prefs.theme);
  const docId = useStore((s) => s.doc.id);
  const eventCount = useStore((s) => s.doc.events.length);
  const panelOpen = useStore((s) => !!s.editing || !!s.selectedId);
  const formOpen = useStore((s) => !!s.editing);
  const updatedAt = useStore((s) => s.doc.updatedAt);
  const sampleDismissed = useStore((s) => !!s.prefs.sampleDismissed);
  const { openDialog, startNew, newTimeline, setPrefs } = useStore.getState();
  const systemDark = useSystemDark();
  const narrow = useNarrow();
  const theme = useMemo(() => ((pref === 'system' ? systemDark : pref === 'dark') ? DARK : LIGHT), [pref, systemDark]);
  const [dragging, setDragging] = useState(false);

  useEffect(() => applyTheme(theme), [theme]);

  // A link can carry a timeline (#d=…) or point at a gist (#gist=…). Either way it goes to the import review, never straight in.
  useEffect(() => {
    const open = () => {
    const request = parseHash(location.hash);
    if (!request) return;
    const store = useStore.getState();
    const clear = () => {
      try {
        history.replaceState(null, '', location.pathname + location.search);
      } catch {
        /* an embedded frame may not allow it */
      }
    };
    const fail = (err: unknown) => store.toast(err instanceof ImportError ? err.message : 'The shared timeline could not be opened.');
    try {
      if (request.kind === 'data') {
        store.setPendingImport(decodeShare(request.payload));
        clear();
      } else {
        const load = request.kind === 'gist' ? importGist(request.id) : importFromLink(request.url);
        load.then((r) => { store.setPendingImport(r); clear(); }).catch(fail);
      }
    } catch (err) {
      fail(err);
    }
    };
    open();
    // A link pasted into a tab where the app is already open only changes the hash.
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, []);

  // Dropping a file anywhere starts an import.
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
    const enter = (e: DragEvent) => { if (hasFiles(e)) { depth++; setDragging(true); } };
    const leave = (e: DragEvent) => { if (hasFiles(e)) { depth = Math.max(depth - 1, 0); if (!depth) setDragging(false); } };
    const over = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      if ((e.target as Element | null)?.closest?.('.drop')) return; // the import dialog's own drop zone handles it
      const file = e.dataTransfer?.files[0];
      if (!file) return;
      const store = useStore.getState();
      importFile(file)
        .then((r) => store.setPendingImport(r))
        .catch((err) => store.toast(err instanceof ImportError ? err.message : 'That file could not be read.'));
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, []);

  const isSample = docId === 't_sample';
  const backup = useBackupDue();

  return (
    <div className={'app' + (!narrow && (formOpen || (panelOpen && tab !== 'timeline')) ? ' has-panel' : '')}>
      <GlobalKeys />
      <TopBar />
      <main className="main">
        {isSample && !sampleDismissed && (
          <div className="banner">
            <p><strong>This is a sample timeline.</strong> Look around, then start your own or bring one in.</p>
            <div className="btn-row">
              <button type="button" className="btn primary" onClick={() => newTimeline('My timeline')}>Start my own</button>
              <button type="button" className="btn" onClick={() => openDialog('import')}>Import</button>
              <button type="button" className="btn quiet" onClick={() => setPrefs({ sampleDismissed: true })}>Hide this</button>
            </div>
          </div>
        )}
        {backup.due && (
          <div className="banner">
            <p>
              <strong>{backup.changes} changes since {backup.at ? 'your last backup' : 'you started'}.</strong> This timeline is saved only in this browser.
            </p>
            <div className="btn-row">
              {fileAccessSupported() ? (
                <button type="button" className="btn primary" onClick={() => void useStore.getState().saveToNewFile()}>Save to a file…</button>
              ) : (
                <button type="button" className="btn primary" onClick={() => void downloadBackup()}>Download a backup</button>
              )}
              <button type="button" className="btn quiet" onClick={() => useStore.getState().snoozeBackup()}>Later</button>
            </div>
          </div>
        )}
        <Toolbar />
        <DrawingBoundary resetKey={docId + updatedAt + tab}>
        {tab === 'timeline' &&
          (eventCount ? (
            <TimelineView theme={theme} />
          ) : (
            <div className="empty">
              <h2>An empty timeline</h2>
              <p>Add the first event, or bring in a file, a LinkedIn export or a calendar.</p>
              <div className="btn-row center">
                <button type="button" className="btn primary" onClick={() => startNew()}><Plus size={16} /> Add event</button>
                <button type="button" className="btn" onClick={() => openDialog('import')}>Import</button>
              </div>
            </div>
          ))}
        {tab === 'list' && <ListView />}
        {tab === 'places' && (
          <Suspense fallback={<div className="empty"><p>Loading the map…</p></div>}>
            <Places theme={theme} />
          </Suspense>
        )}
        </DrawingBoundary>
      </main>

      {formOpen && narrow && <div className="sheet-backdrop" onClick={() => useStore.getState().cancelEdit()} />}
      <EventPanel />

      {narrow && !panelOpen && !dialog && (
        <button type="button" className="fab" onClick={() => startNew()} aria-label="Add event"><Plus size={24} /></button>
      )}

      {dialog === 'import' && <ImportDialog onClose={() => openDialog(null)} />}
      {dialog === 'share' && <ShareDialog theme={theme} onClose={() => openDialog(null)} />}
      {dialog === 'library' && <LibraryDialog onClose={() => openDialog(null)} />}
      {dialog === 'categories' && <CategoriesDialog onClose={() => openDialog(null)} />}
      {dialog === 'settings' && <SettingsDialog onClose={() => openDialog(null)} />}
      {dialog === 'shortcuts' && <ShortcutsDialog onClose={() => openDialog(null)} />}
      {dialog === 'storage' && <StorageDialog onClose={() => openDialog(null)} />}

      {dragging && <div className="drop-veil"><p>Drop to import</p></div>}
      <Toasts />
    </div>
  );
}
