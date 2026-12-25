import { useState } from 'react';
import {
  ChevronDown, Download, Ellipsis, FileCheck, HardDrive, Keyboard, Monitor, Moon, Plus, Redo2, RefreshCw, Search, Settings, Share2, Sun, Tags,
  TriangleAlert, Undo2, X,
} from 'lucide-react';
import { useStore } from '../store/store';
import { MenuButton, useNarrow, type MenuItem } from './ui';

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#1f1d1a" stroke="var(--line-strong)" />
      <rect x="6" y="9" width="14" height="4" rx="2" fill="#f2b66d" />
      <rect x="11" y="15" width="15" height="4" rx="2" fill="#7aa7f0" />
      <rect x="8" y="21" width="9" height="4" rx="2" fill="#78c6a3" />
    </svg>
  );
}

/** Says where the open timeline is saved, and asks for attention when a save needs the person. */
function SaveStatus({ narrow }: { narrow: boolean }) {
  const durable = useStore((s) => s.durable);
  const link = useStore((s) => s.fileLink);
  const { openDialog, reconnectFile } = useStore.getState();
  const open = () => openDialog('storage');

  if (link?.status === 'needs-permission') {
    return (
      <button type="button" className="save-pill attention" onClick={() => void reconnectFile()} title={`Let the app write to ${link.name} again`}>
        <RefreshCw size={14} /> <span>Reconnect {narrow ? 'file' : link.name}</span>
      </button>
    );
  }
  if (link?.status === 'changed' || link?.status === 'error') {
    return (
      <button type="button" className="save-pill attention" onClick={open} title={link.status === 'changed' ? `${link.name} changed outside the app` : `The last write to ${link.name} failed`}>
        <TriangleAlert size={14} /> <span>{link.status === 'changed' ? 'File changed' : 'File not saved'}</span>
      </button>
    );
  }
  if (!durable && !link) {
    return (
      <button type="button" className="warn-pill" onClick={open} title="This browser is not letting the app store data. Save to a file or download a backup to keep your work.">Not saved</button>
    );
  }
  if (narrow) return null;
  if (link) {
    return (
      <button type="button" className="save-pill" onClick={open} title={`Every change is also written to ${link.name}`}>
        <FileCheck size={14} /> <span>{link.name}</span>
      </button>
    );
  }
  return (
    <button type="button" className="save-pill" onClick={open} title="Saved in this browser. Open saving and backup.">
      <HardDrive size={14} /> <span>In this browser</span>
    </button>
  );
}

export function TopBar() {
  const title = useStore((s) => s.doc.title);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const text = useStore((s) => s.filters.text);
  const theme = useStore((s) => s.prefs.theme);
  const { undo, redo, openDialog, startNew, setFilters, setPrefs } = useStore.getState();
  const narrow = useNarrow();
  const [searching, setSearching] = useState(false);

  const themeItems: MenuItem[] = [
    { label: 'Match device', icon: <Monitor size={16} />, checked: theme === 'system', onSelect: () => setPrefs({ theme: 'system' }), separatorBefore: true },
    { label: 'Light', icon: <Sun size={16} />, checked: theme === 'light', onSelect: () => setPrefs({ theme: 'light' }) },
    { label: 'Dark', icon: <Moon size={16} />, checked: theme === 'dark', onSelect: () => setPrefs({ theme: 'dark' }) },
  ];
  const more: MenuItem[] = [
    ...(narrow
      ? [
          { label: 'Import', icon: <Download size={16} />, onSelect: () => openDialog('import') },
          { label: 'Share and export', icon: <Share2 size={16} />, onSelect: () => openDialog('share') },
          { label: 'Undo', icon: <Undo2 size={16} />, onSelect: undo, disabled: !canUndo, separatorBefore: true },
          { label: 'Redo', icon: <Redo2 size={16} />, onSelect: redo, disabled: !canRedo },
        ]
      : []),
    { label: 'Categories', icon: <Tags size={16} />, onSelect: () => openDialog('categories'), separatorBefore: narrow },
    { label: 'Timeline settings', icon: <Settings size={16} />, onSelect: () => openDialog('settings') },
    { label: 'Saving and backup', icon: <HardDrive size={16} />, onSelect: () => openDialog('storage') },
    ...(narrow ? [] : [{ label: 'Keyboard shortcuts', icon: <Keyboard size={16} />, onSelect: () => openDialog('shortcuts') }]),
    ...themeItems,
  ];

  const searchBox = (
    <div className="search">
      <Search size={15} aria-hidden="true" />
      <input
        id="search-box"
        type="search"
        placeholder="Search events"
        aria-label="Search events"
        value={text}
        onChange={(e) => setFilters({ text: e.target.value })}
        autoFocus={narrow}
      />
      {(text || narrow) && (
        <button type="button" className="icon-btn small" aria-label="Clear search" onClick={() => { setFilters({ text: '' }); setSearching(false); }}><X size={14} /></button>
      )}
    </div>
  );

  if (narrow && searching) {
    return <header className="topbar">{searchBox}</header>;
  }

  return (
    <header className="topbar">
      <button type="button" className="brand" onClick={() => openDialog('library')} title="Your timelines">
        <Logo />
        <span className="brand-title">{title}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      <SaveStatus narrow={narrow} />
      <span className="spacer" />
      {narrow ? (
        <button type="button" className={'icon-btn' + (text ? ' active' : '')} aria-label="Search" onClick={() => setSearching(true)}><Search size={18} /></button>
      ) : (
        <>
          {searchBox}
          <button type="button" className="icon-btn" onClick={undo} disabled={!canUndo} aria-label="Undo" title="Undo (Ctrl/⌘ Z)"><Undo2 size={17} /></button>
          <button type="button" className="icon-btn" onClick={redo} disabled={!canRedo} aria-label="Redo" title="Redo (Ctrl/⌘ Shift Z)"><Redo2 size={17} /></button>
          <button type="button" className="btn" onClick={() => openDialog('import')}><Download size={15} /> <span>Import</span></button>
          <button type="button" className="btn" onClick={() => openDialog('share')}><Share2 size={15} /> <span>Share</span></button>
          <button type="button" className="btn primary" onClick={() => startNew()} title="New event (N)"><Plus size={16} /> <span>Add event</span></button>
        </>
      )}
      <MenuButton className="icon-btn" icon={<Ellipsis size={18} />} items={more} title="More" />
    </header>
  );
}
