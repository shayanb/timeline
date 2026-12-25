import { useState } from 'react';
import { Download, FileCheck, FolderOpen, HardDrive, RefreshCw, Save, TriangleAlert } from 'lucide-react';
import { fileAccessSupported, type FileLink } from '../io/fileLink';
import { exportJson } from '../io/formats';
import { safeFilename, saveFile } from '../io/save';
import { BACKUP_NUDGE, useStore } from '../store/store';
import { Modal } from './ui';

const when = (t: number | string) => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Downloads a full copy and records that a copy left the browser. */
export async function downloadBackup(): Promise<boolean> {
  const { doc, toast, noteBackup } = useStore.getState();
  const name = safeFilename(doc.title, 'json');
  const outcome = await saveFile(name, exportJson(doc), 'application/json');
  if (outcome === 'saved') {
    noteBackup();
    toast(`Saved ${name}.`);
    return true;
  }
  if (outcome === 'failed') toast('The backup could not be downloaded here. Use Share, then copy the JSON.');
  return false;
}

/** True when it is time to suggest a copy outside the browser. */
export function useBackupDue(): { due: boolean; changes: number; at?: string } {
  const id = useStore((s) => s.doc.id);
  const count = useStore((s) => s.doc.events.length);
  const backup = useStore((s) => s.prefs.backups?.[s.doc.id]);
  const link = useStore((s) => s.fileLink);
  const changes = backup?.changes ?? 0;
  const covered = link?.status === 'saved' || link?.status === 'saving';
  const due = id !== 't_sample' && count > 0 && !covered && changes >= BACKUP_NUDGE && changes >= (backup?.snoozedAt ?? -BACKUP_NUDGE) + BACKUP_NUDGE;
  return { due, changes, at: backup?.at };
}

function FileSection({ link }: { link: FileLink | null }) {
  const { saveToNewFile, openFileAndLink, reconnectFile, loadFileChanges, overwriteFile, stopFileSaving } = useStore.getState();
  const [busy, setBusy] = useState(false);
  const run = (work: () => Promise<void>) => async () => {
    setBusy(true);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  };

  if (!fileAccessSupported()) {
    return (
      <p className="field-hint">
        This browser can't keep writing to a file by itself. Chrome and Edge on a computer can. Here, download a backup now and then; the app reminds you after {BACKUP_NUDGE} changes.
      </p>
    );
  }
  if (!link) {
    return (
      <>
        <p className="field-hint">
          Pick a file once, and every change is written to it as well. Keep it in a folder that is synced or backed up, and your timeline no longer depends on this browser.
        </p>
        <div className="btn-row">
          <button type="button" className="btn primary" disabled={busy} onClick={run(saveToNewFile)}><Save size={15} /> Save to a file…</button>
          <button type="button" className="btn" disabled={busy} onClick={run(openFileAndLink)}><FolderOpen size={15} /> Open a file…</button>
        </div>
        <p className="field-hint">Opening a file makes a new timeline from it and saves changes back to that file, in this app's format.</p>
      </>
    );
  }
  const stop = <button type="button" className="btn quiet" disabled={busy} onClick={run(stopFileSaving)}>Stop saving to this file</button>;
  if (link.status === 'needs-permission') {
    return (
      <>
        <p className="field-hint"><TriangleAlert size={14} /> The browser wants your OK before it writes to <strong>{link.name}</strong> again. Until then, changes are saved in the browser only.</p>
        <div className="btn-row">
          <button type="button" className="btn primary" disabled={busy} onClick={run(reconnectFile)}><RefreshCw size={15} /> Reconnect {link.name}</button>
          {stop}
        </div>
      </>
    );
  }
  if (link.status === 'changed') {
    return (
      <>
        <p className="field-hint"><TriangleAlert size={14} /> <strong>{link.name}</strong> was changed outside this app since it was last saved from here. Nothing is written until you choose.</p>
        <div className="btn-row">
          <button type="button" className="btn primary" disabled={busy} onClick={run(loadFileChanges)}>Load the file</button>
          <button type="button" className="btn" disabled={busy} onClick={run(overwriteFile)}>Keep mine and overwrite the file</button>
          {stop}
        </div>
        <p className="field-hint">Loading the file replaces the events here. You can undo it.</p>
      </>
    );
  }
  if (link.status === 'error') {
    return (
      <>
        <p className="field-hint"><TriangleAlert size={14} /> The last write to <strong>{link.name}</strong> did not work. The file may have been moved or deleted. Your changes are still in the browser.</p>
        <div className="btn-row">
          <button type="button" className="btn primary" disabled={busy} onClick={run(overwriteFile)}>Try again</button>
          <button type="button" className="btn" disabled={busy} onClick={run(saveToNewFile)}>Save to another file…</button>
          {stop}
        </div>
      </>
    );
  }
  return (
    <>
      <p className="field-hint">
        <FileCheck size={14} /> Every change is also written to <strong>{link.name}</strong>.{link.savedAt ? ` Last written ${when(link.savedAt)}.` : ''}
      </p>
      <div className="btn-row">
        <button type="button" className="btn" disabled={busy} onClick={run(saveToNewFile)}>Save to another file…</button>
        {stop}
      </div>
    </>
  );
}

/** Where the open timeline is kept: the browser, a file on disk, and backups. */
export function StorageDialog({ onClose }: { onClose: () => void }) {
  const durable = useStore((s) => s.durable);
  const link = useStore((s) => s.fileLink);
  const backup = useStore((s) => s.prefs.backups?.[s.doc.id]);
  const isSample = useStore((s) => s.doc.id === 't_sample');

  return (
    <Modal title="Saving and backup" onClose={onClose}>
      <div className="form">
        <div className="field">
          <span className="field-label"><HardDrive size={14} /> In this browser</span>
          <span className="field-hint">
            {durable
              ? 'Saved here as you work. Nothing is sent anywhere. Clearing this browser\'s site data would remove it, and other browsers and devices do not see it.'
              : 'This browser is not letting the app store data, so changes last only until the page closes. Save to a file or download a backup to keep them.'}
          </span>
        </div>
        <div className="field">
          <span className="field-label"><Save size={14} /> In a file on your disk</span>
          {isSample ? <span className="field-hint">Start your own timeline first; the sample is not worth a file.</span> : <FileSection link={link} />}
        </div>
        <div className="field">
          <span className="field-label"><Download size={14} /> Backup copy</span>
          <span className="field-hint">
            {backup?.at ? `A full copy last left this browser on ${when(backup.at)}. ` : 'No full copy has left this browser yet. '}
            {backup?.changes ? `${backup.changes} ${backup.changes === 1 ? 'change' : 'changes'} since.` : ''}
          </span>
          <div className="btn-row">
            <button type="button" className="btn" onClick={() => void downloadBackup()}><Download size={15} /> Download a backup</button>
          </div>
          <span className="field-hint">The backup is a JSON file. Import it here, on any device, to get everything back.</span>
        </div>
      </div>
    </Modal>
  );
}
