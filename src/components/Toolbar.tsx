import { ChartGantt, Globe, List, ListFilter } from 'lucide-react';
import { filtersActive, useStore, type Tab } from '../store/store';
import { MenuButton, Segmented } from './ui';

const TABS: Array<{ value: Tab; label: string; icon: React.ReactNode }> = [
  { value: 'timeline', label: 'Timeline', icon: <ChartGantt size={15} /> },
  { value: 'list', label: 'List', icon: <List size={15} /> },
  { value: 'places', label: 'Places', icon: <Globe size={15} /> },
];

/** Tabs, the category legend (tap a category to hide or show it) and the filter menu. */
export function Toolbar() {
  const tab = useStore((s) => s.tab);
  const doc = useStore((s) => s.doc);
  const filters = useStore((s) => s.filters);
  const { setTab, patchCategory, setFilters, clearFilters, commit } = useStore.getState();
  const active = filtersActive(doc, filters);
  const toggleType = (t: 'range' | 'milestone' | 'life') => setFilters({ types: { ...filters.types, [t]: !filters.types[t] } });

  return (
    <div className="toolbar">
      <Segmented label="View" value={tab} options={TABS} onChange={setTab} />
      <div className="legend" role="group" aria-label="Categories">
        {doc.categories.map((c) => (
          <button
            key={c.id}
            type="button"
            className={'legend-chip' + (c.hidden ? ' off' : '')}
            aria-pressed={!c.hidden}
            title={c.hidden ? `Show ${c.name}` : `Hide ${c.name}`}
            onClick={() => patchCategory(c.id, { hidden: !c.hidden })}
          >
            <i style={{ background: c.color }} />
            {c.name}
          </button>
        ))}
      </div>
      <MenuButton
        className={'btn quiet' + (active ? ' active' : '')}
        icon={<ListFilter size={15} />}
        label={active ? 'Filtered' : 'Filter'}
        items={[
          { label: 'Periods', checked: filters.types.range, onSelect: () => toggleType('range') },
          { label: 'Milestones', checked: filters.types.milestone, onSelect: () => toggleType('milestone') },
          { label: 'Life events', checked: filters.types.life, onSelect: () => toggleType('life') },
          { label: 'Important only', checked: filters.importantOnly, onSelect: () => setFilters({ importantOnly: !filters.importantOnly }), separatorBefore: true },
          {
            label: 'Show everything',
            disabled: !active,
            separatorBefore: true,
            onSelect: () => {
              clearFilters();
              if (doc.categories.some((c) => c.hidden)) commit('Show all categories', (d) => d.categories.forEach((c) => delete c.hidden));
            },
          },
        ]}
      />
    </div>
  );
}
