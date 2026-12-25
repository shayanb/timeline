import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { sampleDoc } from '../src/data/sample';
import { encodeShare } from '../src/io/share';
import { entryOf, loadDoc, loadIndex } from '../src/store/persist';
import { defaultFilters, useStore } from '../src/store/store';

const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 320)));

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/');
  const doc = sampleDoc();
  useStore.setState((s) => ({
    doc, library: [entryOf(doc)], past: [], future: [], view: null, selectedId: null, editing: null, filters: defaultFilters(),
    collapsedParents: new Set(), fitRequest: s.fitRequest + 1, tab: 'timeline', dialog: null, pendingImport: null, toasts: [],
    fileLink: null, prefs: { theme: 'system' },
  }));
});

afterEach(cleanup);

describe('the app', () => {
  it('draws the sample timeline with lanes, bars, milestones and life events', async () => {
    const { container } = render(<App />);
    expect(screen.getByText('Maya Lind: a sample life')).toBeTruthy();
    await waitFor(() => expect(container.querySelector('svg.tl-body')).toBeTruthy());
    const ids = [...container.querySelectorAll('[data-id]')].map((el) => el.getAttribute('data-id'));
    for (const id of ['home-lis', 'studio', 'thesis', 'wedding', 'japan']) expect(ids).toContain(id);
    expect(container.querySelectorAll('[data-lane-head]').length).toBe(5);
    expect(container.querySelector('[data-today]')).toBeTruthy();
    // Every lane name is drawn.
    const text = container.querySelector('svg.tl-body')!.textContent!;
    for (const lane of ['HOME', 'EDUCATION', 'CAREER', 'PROJECTS', 'TRAVEL']) expect(text).toContain(lane);
  });

  it('adds an event through the form, saves it in the browser, and undoes it', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: /add event/i }));
    const form = screen.getByLabelText('New event');
    // Saving with no title shows what is missing and saves nothing.
    await user.click(within(form).getByRole('button', { name: 'Add event' }));
    expect(within(form).getByText('Give it a name.')).toBeTruthy();
    await user.type(within(form).getByPlaceholderText('What happened?'), 'Sabbatical');
    await user.click(within(form).getByRole('radio', { name: 'Period' }));
    const year = within(form).getByLabelText('Start date, year');
    await user.clear(year);
    await user.type(year, '2027');
    await user.selectOptions(within(form).getByLabelText('Start date, month'), '3');
    // Retyping the year keeps the month and day that were there.
    expect((within(form).getByLabelText('Start date, day') as HTMLSelectElement).value).not.toBe('0');
    await user.selectOptions(within(form).getByLabelText('Start date, day'), '0');
    await user.click(within(form).getByLabelText(/still going on/i));
    await user.click(within(form).getByRole('button', { name: 'Add event' }));

    const added = useStore.getState().doc.events.find((e) => e.title === 'Sabbatical')!;
    expect(added).toMatchObject({ type: 'range', start: '2027-03', end: 'present', categoryId: 'home' });
    expect(useStore.getState().selectedId).toBe(added.id);

    await flush();
    const stored = loadDoc(loadIndex().current!)!;
    expect(stored.events.some((e) => e.title === 'Sabbatical')).toBe(true);

    await user.keyboard('{Escape}');
    await user.keyboard('{Control>}z{/Control}');
    expect(useStore.getState().doc.events.some((e) => e.title === 'Sabbatical')).toBe(false);
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    expect(useStore.getState().doc.events.some((e) => e.title === 'Sabbatical')).toBe(true);
  });

  it('selects an event on tap, shows its details, edits and deletes it', async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    await waitFor(() => expect(container.querySelector('[data-id="studio"]')).toBeTruthy());
    const bar = container.querySelector('[data-id="studio"] .tl-shape')!;
    fireEvent.pointerDown(bar, { pointerId: 1, clientX: 400, clientY: 300, button: 0, pointerType: 'mouse' });
    fireEvent.pointerUp(bar, { pointerId: 1, clientX: 400, clientY: 300, pointerType: 'mouse' });
    const panel = screen.getByLabelText('Selected event');
    expect(within(panel).getByText('Design lead at Farol Studio')).toBeTruthy();
    expect(within(panel).getByText(/Apr 2019 – present/)).toBeTruthy();
    expect(within(panel).getByText('Made partner')).toBeTruthy(); // its children are listed

    await user.click(within(panel).getByRole('button', { name: /edit/i }));
    const form = screen.getByLabelText('Edit event');
    const title = within(form).getByPlaceholderText('What happened?');
    await user.clear(title);
    await user.type(title, 'Partner at Farol');
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    expect(useStore.getState().doc.events.find((e) => e.id === 'studio')!.title).toBe('Partner at Farol');

    await user.click(within(screen.getByLabelText('Selected event')).getByRole('button', { name: 'Delete' }));
    const doc = useStore.getState().doc;
    expect(doc.events.some((e) => e.id === 'studio')).toBe(false);
    // Its children are kept and no longer point at it.
    expect(doc.events.find((e) => e.id === 'studio-partner')!.parentId).toBeUndefined();
    await user.click(screen.getByTitle(/^Undo/));
    expect(useStore.getState().doc.events.some((e) => e.id === 'studio')).toBe(true);
  });

  it('drags the selected bar to new dates and leaves others alone', async () => {
    const { container } = render(<App />);
    await waitFor(() => expect(container.querySelector('[data-id="japan"]')).toBeTruthy());
    // Zoom in so two months are a comfortable drag.
    act(() => useStore.getState().setView({ start: useStore.getState().view!.start + 9000, pxPerDay: 0.5 }));
    const view = useStore.getState().view!;
    act(() => useStore.getState().select('japan'));
    const before = useStore.getState().doc.events.find((e) => e.id === 'japan')!;
    const bar = container.querySelector('[data-id="japan"] .tl-shape')!;
    const dx = Math.round(view.pxPerDay * 30.4375 * 2); // two months to the right
    fireEvent.pointerDown(bar, { pointerId: 1, clientX: 500, clientY: 300, button: 0, pointerType: 'mouse' });
    fireEvent.pointerMove(bar, { pointerId: 1, clientX: 500 + dx, clientY: 300, pointerType: 'mouse' });
    fireEvent.pointerUp(bar, { pointerId: 1, clientX: 500 + dx, clientY: 300, pointerType: 'mouse' });
    const after = useStore.getState().doc.events.find((e) => e.id === 'japan')!;
    expect(before.start).toBe('2016-10-08');
    expect(after.start).toBe('2016-12-08');
    expect(after.end).toBe('2016-12-29');
  });

  it('keeps a year-only date a year when its bar is dragged', async () => {
    act(() => useStore.getState().saveEvent({ id: 'yr', title: 'Somewhere', type: 'range', start: '2015', end: '2017', categoryId: 'home' }));
    const { container } = render(<App />);
    await waitFor(() => expect(container.querySelector('[data-id="yr"]')).toBeTruthy());
    act(() => useStore.getState().setView({ start: useStore.getState().view!.start + 8000, pxPerDay: 0.5 }));
    act(() => useStore.getState().select('yr'));
    const bar = container.querySelector('[data-id="yr"] .tl-shape')!;
    const dx = Math.round(0.5 * 365.25); // one year to the right
    fireEvent.pointerDown(bar, { pointerId: 1, clientX: 400, clientY: 300, button: 0, pointerType: 'mouse' });
    fireEvent.pointerMove(bar, { pointerId: 1, clientX: 400 + dx, clientY: 300, pointerType: 'mouse' });
    fireEvent.pointerUp(bar, { pointerId: 1, clientX: 400 + dx, clientY: 300, pointerType: 'mouse' });
    const after = useStore.getState().doc.events.find((e) => e.id === 'yr')!;
    expect(after.start).toMatch(/^\d{4}(-\d{2}){0,2}$/);
    expect(after.end).toMatch(/^\d{4}(-\d{2}){0,2}$/);
    expect(after.start.slice(0, 4)).toBe('2016');
    expect(after.end!.slice(0, 4)).toBe('2018');
    // The length of the period is unchanged.
    expect(after.start.length).toBe(after.end!.length);
  });

  it('closes the form with Escape from inside a field, and undoes with the keyboard', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: /add event/i }));
    const form = screen.getByLabelText('New event');
    await user.type(within(form).getByPlaceholderText('What happened?'), 'Half typed');
    await user.keyboard('{Escape}');
    expect(screen.queryByLabelText('New event')).toBeNull();
    expect(useStore.getState().doc.events.some((e) => e.title === 'Half typed')).toBe(false);
    const count = useStore.getState().doc.events.length;
    act(() => useStore.getState().saveEvent({ id: 'k1', title: 'Keyed', type: 'milestone', start: '2024-05-01' }));
    (document.activeElement as HTMLElement | null)?.blur();
    await user.keyboard('{Control>}z{/Control}');
    expect(useStore.getState().doc.events).toHaveLength(count);
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    expect(useStore.getState().doc.events).toHaveLength(count + 1);
  });

  it('pans when dragging empty space and zooms with the buttons', async () => {
    const { container } = render(<App />);
    await waitFor(() => expect(container.querySelector('svg.tl-body')).toBeTruthy());
    const v0 = useStore.getState().view!;
    const body = container.querySelector('svg.tl-body [data-lane]')!;
    fireEvent.pointerDown(body, { pointerId: 1, clientX: 600, clientY: 300, button: 0, pointerType: 'mouse' });
    fireEvent.pointerMove(body, { pointerId: 1, clientX: 500, clientY: 300, pointerType: 'mouse' });
    fireEvent.pointerUp(body, { pointerId: 1, clientX: 500, clientY: 300, pointerType: 'mouse' });
    const v1 = useStore.getState().view!;
    expect(v1.start).toBeCloseTo(v0.start + 100 / v0.pxPerDay, 3);
    expect(useStore.getState().doc.events).toEqual(sampleDoc().events.map((e) => expect.objectContaining({ id: e.id, start: e.start })));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    await waitFor(() => expect(useStore.getState().view!.pxPerDay).toBeGreaterThan(v1.pxPerDay * 1.5), { timeout: 2000 });
  });

  it('folds a lane when its name is tapped and hides one from the legend', async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    await waitFor(() => expect(container.querySelector('[data-lane-head="travel"]')).toBeTruthy());
    const head = container.querySelector('[data-lane-head="travel"] rect')!;
    fireEvent.pointerDown(head, { pointerId: 1, clientX: 30, clientY: 300, button: 0, pointerType: 'mouse' });
    fireEvent.pointerUp(head, { pointerId: 1, clientX: 30, clientY: 300, pointerType: 'mouse' });
    expect(useStore.getState().doc.categories.find((c) => c.id === 'travel')!.collapsed).toBe(true);
    expect(container.querySelector('[data-id="japan"]')).toBeNull();

    await user.click(screen.getByTitle('Hide Career'));
    expect(container.querySelector('[data-lane-head="career"]')).toBeNull();
    expect(container.querySelector('[data-id="studio"]')).toBeNull();
  });

  it('filters by search and shows the list and places tabs', async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    await user.type(screen.getByLabelText('Search events'), 'lisbon');
    await waitFor(() => expect(container.querySelector('[data-id="home-lis"]')).toBeTruthy());
    expect(container.querySelector('[data-id="japan"]')).toBeNull();
    await user.clear(screen.getByLabelText('Search events'));

    await user.click(screen.getByRole('radio', { name: 'List' }));
    expect(screen.getByText('Tram 28 photo zine')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '2016' })).toBeTruthy();

    await user.click(screen.getByRole('radio', { name: 'Places' }));
    await waitFor(() => expect(screen.getByText('Time by country')).toBeTruthy(), { timeout: 4000 });
    expect(container.querySelectorAll('svg.map path').length).toBeGreaterThan(150);
    expect(screen.getByText('Where the time went')).toBeTruthy();
    expect(screen.getAllByText('Sweden').length).toBeGreaterThan(0);
    // Days per country for each year, newest first, with the older years behind a button.
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(9);
    expect(within(table).getByRole('rowheader', { name: '2026' })).toBeTruthy();
    expect(within(table).queryByRole('rowheader', { name: '1990' })).toBeNull();
    await user.click(screen.getByRole('button', { name: /Show all \d+ years/ }));
    expect(within(table).getByRole('rowheader', { name: '1990' })).toBeTruthy();
    expect(screen.queryByText('Places and categories')).toBeNull();
  });

  it('says where the timeline is saved and suggests a backup after many changes', async () => {
    const user = userEvent.setup();
    act(() => useStore.getState().newTimeline('Mine'));
    render(<App />);
    await user.click(screen.getByRole('button', { name: /In this browser/ }));
    const dialog = screen.getByRole('dialog', { name: 'Saving and backup' });
    expect(within(dialog).getByText(/No full copy has left this browser yet/)).toBeTruthy();
    // This test browser cannot write files, so the dialog says so and offers a download.
    expect(within(dialog).getByText(/can't keep writing to a file by itself/)).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: /Download a backup/ })).toBeTruthy();
    await user.keyboard('{Escape}');

    expect(screen.queryByText(/changes since/)).toBeNull();
    act(() => {
      for (let i = 0; i < 21; i++) useStore.getState().saveEvent({ id: `b${i}`, title: `Thing ${i}`, type: 'milestone', start: '2024-05-01' });
    });
    await flush();
    expect(screen.getByText(/21 changes since you started/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Later' }));
    expect(screen.queryByText(/changes since you started/)).toBeNull();
    // A full copy leaving the browser clears the count.
    act(() => useStore.getState().noteBackup());
    expect(useStore.getState().prefs.backups?.[useStore.getState().doc.id]?.changes).toBe(0);
  });

  it('imports pasted text through the review step, as a merge', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getAllByRole('button', { name: /^import$/i })[0]);
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: 'Paste' }));
    fireEvent.change(within(dialog).getByLabelText('Text to import'), { target: { value: '2027 - 2028: Sailing trip\nWedding (15 June 2019)\nnothing here' } });
    await user.click(within(dialog).getByRole('button', { name: 'Read it' }));
    const review = screen.getByRole('dialog');
    expect(within(review).getByText(/Found/).textContent).toContain('2 events');
    await user.click(within(review).getByLabelText(/Add to/));
    await user.click(within(review).getByRole('button', { name: /Add 2 events/ }));
    const titles = useStore.getState().doc.events.map((e) => e.title);
    expect(titles).toContain('Sailing trip');
    expect(useStore.getState().doc.categories.some((c) => c.name === 'Imported')).toBe(true);
    expect(useStore.getState().doc.events.length).toBe(sampleDoc().events.length + 2);
  });

  it('opens a timeline carried in a link for review, not straight into the data', async () => {
    const shared = sampleDoc();
    shared.title = 'Shared with you';
    history.replaceState(null, '', '/#d=' + encodeShare(shared));
    render(<App />);
    const review = await screen.findByRole('dialog');
    expect(within(review).getByText(/Shared link/)).toBeTruthy();
    expect(location.hash).toBe('');
    expect(useStore.getState().doc.title).toBe('Maya Lind: a sample life');
  });

  it('opens every dialog without errors', async () => {
    const user = userEvent.setup();
    render(<App />);
    for (const d of ['share', 'library', 'categories', 'settings', 'shortcuts', 'import', 'storage'] as const) {
      act(() => useStore.getState().openDialog(d));
      expect(screen.getByRole('dialog')).toBeTruthy();
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).toBeNull();
    }
  });

  it('keeps several timelines and switches between them', async () => {
    render(<App />);
    // An untouched sample is dropped when you start your own…
    act(() => useStore.getState().newTimeline('First'));
    expect(screen.getByText('An empty timeline')).toBeTruthy();
    expect(useStore.getState().library.map((l) => l.title)).toEqual(['First']);
    // …but a timeline with work in it is kept.
    act(() => useStore.getState().saveEvent({ id: 'e1', title: 'Something', type: 'milestone', start: '2024-05-01' }));
    act(() => useStore.getState().newTimeline('Second'));
    expect(useStore.getState().library.map((l) => l.title)).toEqual(['Second', 'First']);
    const first = useStore.getState().library[1].id;
    act(() => useStore.getState().openTimeline(first));
    expect(useStore.getState().doc.events.map((e) => e.title)).toEqual(['Something']);
    await flush();
    expect(loadIndex().current).toBe(first);
    act(() => useStore.getState().deleteTimeline(useStore.getState().library.find((l) => l.title === 'Second')!.id));
    expect(useStore.getState().library.map((l) => l.title)).toEqual(['First']);
    // Deleting the open timeline falls back to another, or to a fresh empty one.
    act(() => useStore.getState().deleteTimeline(first));
    expect(useStore.getState().doc.events).toHaveLength(0);
    expect(useStore.getState().library).toHaveLength(1);
    await flush();
    // Nothing of the deleted timeline is left in the browser's storage.
    expect(loadDoc(first)).toBeNull();
    expect(loadIndex().items.some((i) => i.id === first)).toBe(false);
  });
});
