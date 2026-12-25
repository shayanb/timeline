import { beforeEach, describe, expect, it } from 'vitest';
import { sampleDoc } from '../src/data/sample';
import { adopt, attach, forgetAllLinks, linkState, readLinked, serializeFor, unlink, writeLinked, type FileHandleLike } from '../src/io/fileLink';
import { importJson, importYaml } from '../src/io/formats';
import { emptyDoc } from '../src/model/doc';
import { entryOf } from '../src/store/persist';
import { BACKUP_NUDGE, defaultFilters, useStore } from '../src/store/store';

/** A stand-in for a file on disk, with the browser's permission behaviour. */
function fakeFile(name: string, initial = '') {
  const state = { text: initial, lastModified: 1_000_000, permission: 'granted' as 'granted' | 'prompt' | 'denied', writes: 0, failWrites: false };
  const handle: FileHandleLike = {
    name,
    getFile: async () => ({ lastModified: state.lastModified, text: async () => state.text }),
    createWritable: async () => {
      if (state.failWrites) throw new Error('gone');
      let pending = '';
      return {
        write: async (data: string) => {
          pending = data;
        },
        close: async () => {
          state.text = pending;
          state.lastModified += 10_000;
          state.writes++;
        },
      };
    },
    queryPermission: async () => state.permission,
    requestPermission: async () => (state.permission = 'granted'),
  };
  return { handle, state };
}

const settle = () => new Promise((r) => setTimeout(r, 30));

describe('a timeline saved to a file on disk', () => {
  beforeEach(() => forgetAllLinks());

  it('writes JSON or YAML by the file name, and both read back whole', async () => {
    const doc = sampleDoc();
    const json = fakeFile('life.json');
    expect((await attach(doc, json.handle)).status).toBe('saved');
    expect(importJson(json.state.text).events).toHaveLength(doc.events.length);
    const yaml = fakeFile('life.yaml');
    await attach({ ...doc, id: 'other' }, yaml.handle);
    expect(yaml.state.text).not.toMatch(/^\s*\{/);
    expect(importYaml(yaml.state.text).events).toHaveLength(doc.events.length);
    expect(serializeFor('x.YML', doc)).toBe(yaml.state.text.replace(/id: other/, `id: ${doc.id}`));
  });

  it('will not write without permission, and says so', async () => {
    const doc = sampleDoc();
    const f = fakeFile('life.json');
    await attach(doc, f.handle);
    f.state.permission = 'prompt';
    expect((await writeLinked(doc)).status).toBe('needs-permission');
    expect((await linkState(doc.id))?.status).toBe('needs-permission');
    expect(f.state.writes).toBe(1);
  });

  it('does not write over a file that changed outside the app unless told to', async () => {
    const doc = sampleDoc();
    const f = fakeFile('life.json');
    await attach(doc, f.handle);
    // Someone edits the file by hand.
    f.state.text = '{"events":[]}';
    f.state.lastModified += 60_000;
    expect((await linkState(doc.id))?.status).toBe('changed');
    expect((await writeLinked(doc)).status).toBe('changed');
    expect(f.state.text).toBe('{"events":[]}');
    expect((await writeLinked(doc, { force: true })).status).toBe('saved');
    expect(importJson(f.state.text).events.length).toBe(doc.events.length);
    // Reading the file accepts its state as the new baseline.
    f.state.lastModified += 60_000;
    expect((await readLinked(doc.id))?.name).toBe('life.json');
    expect((await linkState(doc.id))?.status).toBe('saved');
  });

  it('reports a failed write and forgets a file on request', async () => {
    const doc = sampleDoc();
    const f = fakeFile('life.json');
    await attach(doc, f.handle);
    f.state.failWrites = true;
    expect((await writeLinked(doc)).status).toBe('error');
    await unlink(doc.id);
    expect(await linkState(doc.id)).toBeNull();
  });
});

describe('the store with a file and backups', () => {
  beforeEach(() => {
    forgetAllLinks();
    localStorage.clear();
    const doc = emptyDoc('Mine');
    useStore.setState((s) => ({
      doc, library: [entryOf(doc)], past: [], future: [], view: null, selectedId: null, editing: null, filters: defaultFilters(),
      fitRequest: s.fitRequest + 1, tab: 'timeline', dialog: null, pendingImport: null, toasts: [], fileLink: null, prefs: { theme: 'system' },
    }));
  });

  const add = (n: number) => {
    for (let i = 0; i < n; i++) useStore.getState().saveEvent({ id: `e${Date.now()}_${i}_${Math.random()}`, title: `Event ${i}`, type: 'milestone', start: '2024-05-01' });
  };
  const persisted = () => new Promise((r) => setTimeout(r, 330));

  it('writes each change to the linked file and stops when the file changes outside', async () => {
    const f = fakeFile('mine.json');
    const id = useStore.getState().doc.id;
    useStore.setState({ fileLink: await adopt(id, f.handle) });
    add(2);
    await persisted();
    await settle();
    expect(f.state.writes).toBe(1); // changes close together are written once
    expect(importJson(f.state.text).events).toHaveLength(2);
    expect(useStore.getState().fileLink?.status).toBe('saved');

    f.state.text = JSON.stringify({ format: 'timeline', version: 2, title: 'Mine', categories: [], events: [{ id: 'x', title: 'Edited by hand', type: 'milestone', start: '2020' }] });
    f.state.lastModified += 60_000;
    add(1);
    await persisted();
    await settle();
    expect(useStore.getState().fileLink?.status).toBe('changed');
    expect(f.state.text).toContain('Edited by hand');

    // Loading the file replaces the events, and can be undone.
    await useStore.getState().loadFileChanges();
    expect(useStore.getState().doc.events.map((e) => e.title)).toEqual(['Edited by hand']);
    useStore.getState().undo();
    expect(useStore.getState().doc.events).toHaveLength(3);
  });

  it('counts changes since the last backup, and a file or a download resets the count', async () => {
    const id = useStore.getState().doc.id;
    add(BACKUP_NUDGE + 1);
    await persisted();
    expect(useStore.getState().prefs.backups?.[id]?.changes).toBe(BACKUP_NUDGE + 1);
    useStore.getState().snoozeBackup();
    expect(useStore.getState().prefs.backups?.[id]?.snoozedAt).toBe(BACKUP_NUDGE + 1);
    useStore.getState().noteBackup();
    expect(useStore.getState().prefs.backups?.[id]).toMatchObject({ changes: 0 });
    expect(useStore.getState().prefs.backups?.[id]?.at).toBeTruthy();

    const f = fakeFile('mine.json');
    useStore.setState({ fileLink: await adopt(id, f.handle) });
    add(3);
    await persisted();
    await settle();
    expect(f.state.writes).toBe(1);
    expect(useStore.getState().prefs.backups?.[id]?.changes).toBe(0);
  });

  it('forgets the file when its timeline is deleted, without touching the file', async () => {
    const f = fakeFile('mine.json', 'keep me');
    const id = useStore.getState().doc.id;
    useStore.setState({ fileLink: await adopt(id, f.handle) });
    useStore.getState().deleteTimeline(id);
    await settle();
    expect(await linkState(id)).toBeNull();
    expect(f.state.text).toBe('keep me');
    expect(useStore.getState().fileLink).toBeNull();
  });
});
