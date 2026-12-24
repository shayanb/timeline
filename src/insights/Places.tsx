import { useMemo, useRef, useState, type ReactNode } from 'react';
import { geoNaturalEarth1, geoPath, type GeoPermissibleObjects } from 'd3-geo';
import { hierarchy, partition, type HierarchyRectangularNode } from 'd3-hierarchy';
import { interpolateRgb } from 'd3-interpolate';
import { arc as d3arc } from 'd3-shape';
import { feature } from 'topojson-client';
import type { FeatureCollection, Geometry } from 'geojson';
import type { Topology } from 'topojson-specification';
import world from 'world-atlas/countries-110m.json';
import { formatDay, todayDay } from '../model/dates';
import { mix } from '../model/colors';
import { useStore, visibleEvents } from '../store/store';
import { Segmented } from '../components/ui';
import type { Theme } from '../timeline/theme';
import { computePlaceStats, formatDays, type CountryStat, type PlaceStats } from './stats';

const countries = (feature(world as unknown as Topology, (world as unknown as Topology).objects.countries) as unknown as FeatureCollection<Geometry, { name: string }>).features.filter(
  (f) => f.properties.name !== 'Antarctica',
);

interface Tip {
  x: number;
  y: number;
  value: string;
  label: string;
  extra?: string;
}

/** One sequential hue: more days is darker in light mode and brighter in dark mode. */
function ramp(theme: Theme): (t: number) => string {
  return theme.name === 'light' ? interpolateRgb('#dfe8fb', '#2444b0') : interpolateRgb('#27345d', '#a9bcff');
}

export default function Places({ theme }: { theme: Theme }) {
  const doc = useStore((s) => s.doc);
  const filters = useStore((s) => s.filters);
  const view = useStore((s) => s.view);
  const width = useStore((s) => s.width);
  const [scope, setScope] = useState<'all' | 'view'>('all');
  const today = todayDay();

  const events = useMemo(() => visibleEvents(doc, filters), [doc, filters]);
  const window = scope === 'view' && view && width ? { from: Math.floor(view.start), to: Math.ceil(view.start + width / view.pxPerDay) } : undefined;
  const stats = useMemo(
    () => computePlaceStats(doc, events, today, window),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, events, today, window?.from, window?.to],
  );

  if (!stats.countries.length) {
    return (
      <div className="empty">
        <h2>No places yet</h2>
        <p>{events.some((e) => e.place?.country) ? 'Nothing with a place falls in this range.' : 'Add a country (and a city, if you like) to your events to see where the time went.'}</p>
        {scope === 'view' && <button type="button" className="btn" onClick={() => setScope('all')}>Show all time</button>}
      </div>
    );
  }

  const top = stats.countries[0];
  return (
    <div className="places">
      <div className="places-filter">
        <Segmented label="Time range" value={scope} onChange={setScope} options={[{ value: 'all', label: 'All time' }, { value: 'view', label: 'Range on the timeline' }]} />
        <span className="muted">{formatDay(stats.from).replace(/^\d+ /, '')} – {formatDay(stats.to - 1).replace(/^\d+ /, '')}</span>
      </div>
      <div className="tiles">
        <Tile label="Countries" value={String(stats.countries.length)} />
        <Tile label="Cities" value={String(stats.cities.length)} />
        <Tile label="Most time" value={top.label} sub={`${formatDays(top.days)}, ${Math.round(top.share * 100)}%`} />
        <Tile label="Time with a place" value={formatDays(stats.placedDays)} />
      </div>
      <div className="places-grid">
        <section className="card chart-card map-card">
          <h3>Time by country</h3>
          <WorldMap stats={stats} theme={theme} />
        </section>
        <section className="card chart-card">
          <h3>Where the time went</h3>
          <RankedList stats={stats} />
        </section>
        <section className="card chart-card">
          <h3>Places and categories</h3>
          <Sunburst stats={stats} theme={theme} />
        </section>
      </div>
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="tile card">
      <span className="tile-label">{label}</span>
      <span className="tile-value">{value}</span>
      {sub && <span className="tile-sub">{sub}</span>}
    </div>
  );
}

/** Tooltip shared by the charts in a card. Positioned inside the card, near the pointer. */
function useTip(): { tip: Tip | null; wrap: { onPointerLeave: (e: React.PointerEvent) => void; onPointerDown: (e: React.PointerEvent) => void }; hit: (t: Omit<Tip, 'x' | 'y'>) => { 'data-tip': true; onPointerMove: (e: React.PointerEvent) => void; onPointerDown: (e: React.PointerEvent) => void; onPointerLeave: (e: React.PointerEvent) => void }; show: (e: React.PointerEvent | React.FocusEvent, t: Omit<Tip, 'x' | 'y'>) => void; hide: () => void; ref: React.RefObject<HTMLDivElement | null>; node: ReactNode } {
  const ref = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const show: ReturnType<typeof useTip>['show'] = (e, t) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    let x: number;
    let y: number;
    if ('clientX' in e) {
      x = e.clientX - box.left;
      y = e.clientY - box.top;
    } else {
      const r = (e.target as Element).getBoundingClientRect();
      x = r.left + r.width / 2 - box.left;
      y = r.top - box.top;
    }
    setTip({ ...t, x: Math.min(Math.max(x, 104), Math.max(box.width - 104, 104)), y });
  };
  /** Props for a mark: hover with a mouse, tap with a finger. */
  const hit = (t: Omit<Tip, 'x' | 'y'>) => ({
    'data-tip': true as const,
    onPointerMove: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse') show(e, t);
    },
    onPointerDown: (e: React.PointerEvent) => show(e, t),
    onPointerLeave: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse') setTip(null);
    },
  });
  const node = tip ? (
    <div className="chart-tip" style={{ left: tip.x, top: tip.y }} role="status">
      <strong>{tip.value}</strong>
      <span>{tip.label}</span>
      {tip.extra && <span>{tip.extra}</span>}
    </div>
  ) : null;
  /** Props for the chart's wrapper: the mouse leaving, or a tap on empty space, puts the tooltip away. */
  const wrap = {
    onPointerLeave: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse') setTip(null);
    },
    onPointerDown: (e: React.PointerEvent) => {
      if (!(e.target as Element).closest('[data-tip]')) setTip(null);
    },
  };
  return { tip, show, hit, wrap, hide: () => setTip(null), ref, node };
}

function WorldMap({ stats, theme }: { stats: PlaceStats; theme: Theme }) {
  const W = 720;
  const H = 360;
  const { hit, wrap, ref, node } = useTip();
  const { path, projection } = useMemo(() => {
    const projection = geoNaturalEarth1().fitExtent([[4, 4], [W - 4, H - 4]], { type: 'FeatureCollection', features: countries } as GeoPermissibleObjects);
    return { path: geoPath(projection), projection };
  }, []);
  const byName = useMemo(() => new Map(stats.countries.map((c) => [c.name, c])), [stats]);
  const max = stats.countries[0]?.days ?? 1;
  const color = ramp(theme);
  // Square-root scale, so a two-week trip is still visible beside twenty years at home.
  const shade = (days: number) => color(0.12 + 0.88 * Math.sqrt(days / max));
  const empty = theme.name === 'light' ? '#eceae5' : '#2b2b29';
  const cityMax = Math.max(...stats.cities.map((c) => c.days), 1);
  const dots = stats.cities.filter((c) => c.coords).map((c) => ({ ...c, xy: projection(c.coords!) })).filter((c) => c.xy);

  return (
    <div className="chart-wrap" ref={ref} {...wrap}>
      <svg viewBox={`0 0 ${W} ${H}`} className="map" role="img" aria-label={`World map. ${stats.countries.slice(0, 5).map((c) => `${c.label}: ${formatDays(c.days)}`).join(', ')}.`}>
        {countries.map((f, i) => {
          const stat = byName.get(f.properties.name);
          return (
            <path
              key={i}
              d={path(f) ?? undefined}
              fill={stat ? shade(stat.days) : empty}
              stroke={theme.surface}
              strokeWidth={0.6}
              className={stat ? 'map-hit' : undefined}
              {...(stat ? hit({ value: formatDays(stat.days), label: stat.label, extra: `${Math.round(stat.share * 100)}% of placed time` }) : {})}
            />
          );
        })}
        {dots.map((c) => {
          const r = 3.5 + 7 * Math.sqrt(c.days / cityMax);
          return (
            <g key={c.name + c.country}>
              <circle cx={c.xy![0]} cy={c.xy![1]} r={r} fill={theme.name === 'light' ? '#1b2a6b' : '#eef2ff'} stroke={theme.surface} strokeWidth={2} />
              {/* A larger invisible target so small cities are easy to hit. */}
              <circle
                cx={c.xy![0]}
                cy={c.xy![1]}
                r={Math.max(r, 12)}
                fill="transparent"
                className="map-hit"
                {...hit({ value: formatDays(c.days), label: `${c.name}, ${stats.countries.find((x) => x.name === c.country)?.label ?? c.country}` })}
              />
            </g>
          );
        })}
      </svg>
      <div className="map-legend" aria-hidden="true">
        <span>Less time</span>
        <i style={{ background: `linear-gradient(to right, ${color(0.12)}, ${color(0.55)}, ${color(1)})` }} />
        <span>More time</span>
        <span className="map-legend-dot"><b style={{ background: theme.name === 'light' ? '#1b2a6b' : '#eef2ff' }} /> City</span>
      </div>
      {stats.unplacedCities.length > 0 && (
        <p className="muted small">
          Not on the map: {stats.unplacedCities.slice(0, 6).join(', ')}
          {stats.unplacedCities.length > 6 ? ` and ${stats.unplacedCities.length - 6} more` : ''}. Add a latitude and longitude to those events to place them.
        </p>
      )}
      {node}
    </div>
  );
}

/** Countries ranked by time, each with a thin bar split by category. Doubles as the table view for the map. */
function RankedList({ stats }: { stats: PlaceStats }) {
  const { show, hit, wrap, hide, ref, node } = useTip();
  const max = stats.countries[0]?.days ?? 1;
  const cats = useMemo(() => {
    const seen = new Map<string, { name: string; color: string }>();
    for (const c of stats.countries) for (const s of c.byCategory) if (!seen.has(s.id)) seen.set(s.id, { name: s.name, color: s.color });
    return [...seen.values()];
  }, [stats]);
  return (
    <div className="chart-wrap" ref={ref} {...wrap}>
      <ul className="ranked">
        {stats.countries.slice(0, 12).map((c) => (
          <li key={c.name}>
            <span className="ranked-name">{c.label}</span>
            <span className="ranked-value">{formatDays(c.days)} <em>{Math.round(c.share * 100)}%</em></span>
            <span className="ranked-bar" style={{ width: `${Math.max((c.days / max) * 100, 1.5)}%` }}>
              {c.byCategory.map((s) => (
                <i
                  key={s.id}
                  style={{ flexGrow: s.days, background: s.color }}
                  tabIndex={0}
                  aria-label={`${c.label}, ${s.name}: ${formatDays(s.days)}`}
                  {...hit({ value: formatDays(s.days), label: `${s.name} in ${c.label}` })}
                  onFocus={(e) => show(e, { value: formatDays(s.days), label: `${s.name} in ${c.label}` })}
                  onBlur={hide}
                />
              ))}
            </span>
          </li>
        ))}
      </ul>
      {stats.countries.length > 12 && <p className="muted small">And {stats.countries.length - 12} more countries with less time.</p>}
      <Legend items={cats} />
      {node}
    </div>
  );
}

function Legend({ items, onToggle }: { items: Array<{ id?: string; name: string; color: string; off?: boolean }>; onToggle?: (id: string) => void }) {
  return (
    <ul className="chart-legend">
      {items.map((c) => (
        <li key={c.name}>
          {onToggle && c.id ? (
            <button type="button" className={c.off ? 'off' : ''} onClick={() => onToggle(c.id!)} title={`Hide ${c.name} everywhere`}>
              <i style={{ background: c.color }} />
              {c.name}
            </button>
          ) : (
            <span>
              <i style={{ background: c.color }} />
              {c.name}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

interface Node {
  name: string;
  color?: string;
  value?: number;
  catId?: string;
  children?: Node[];
}

/** Inner ring: countries. Outer ring: how each country's time splits by category. */
function Sunburst({ stats, theme }: { stats: PlaceStats; theme: Theme }) {
  const { hit, wrap, ref, node } = useTip();
  const doc = useStore((s) => s.doc);
  const size = 300;
  const radius = size / 2;
  const shown: CountryStat[] = stats.countries.slice(0, 8);
  const rest = stats.countries.slice(8);
  const data: Node = {
    name: 'root',
    children: [
      ...shown.map((c) => ({ name: c.label, children: c.byCategory.map((s) => ({ name: s.name, color: s.color, value: s.days, catId: s.id })) })),
      ...(rest.length ? [{ name: 'Other places', children: [{ name: 'All categories', color: theme.ink3, value: rest.reduce((a, c) => a + c.days, 0) }] }] : []),
    ],
  };
  const root = partition<Node>().size([2 * Math.PI, 1])(hierarchy(data).sum((d) => d.value ?? 0));
  const ring = (inner: number, outer: number) =>
    d3arc<HierarchyRectangularNode<Node>>()
      .startAngle((d) => d.x0)
      .endAngle((d) => d.x1)
      .padAngle(0.012)
      .innerRadius(inner)
      .outerRadius(outer)
      .cornerRadius(3);
  const inner = ring(radius * 0.42, radius * 0.68);
  const outer = ring(radius * 0.7, radius * 0.96);
  const total = stats.placedDays || 1;
  const grays = theme.name === 'light' ? ['#55524d', '#7a766f', '#9c988f', '#b9b5ac'] : ['#d8d5cf', '#b3b0a9', '#8d8a84', '#6c6964'];
  const cats = useMemo(() => {
    const seen = new Map<string, { id: string; name: string; color: string }>();
    for (const c of stats.countries) for (const s of c.byCategory) if (!seen.has(s.id)) seen.set(s.id, { id: s.id, name: s.name, color: s.color });
    return [...seen.values()];
  }, [stats]);

  return (
    <div className="chart-wrap sunburst" ref={ref} {...wrap}>
      <svg viewBox={`${-radius} ${-radius} ${size} ${size}`} role="img" aria-label="Time by place, split by category">
        {(root.children ?? []).map((c, i) => {
          const mid = (c.x0 + c.x1) / 2;
          const angle = c.x1 - c.x0;
          const r = radius * 0.55;
          const days = c.value ?? 0;
          return (
            <g key={c.data.name}>
              <path
                d={inner(c) ?? undefined}
                fill={mix(grays[Math.min(i, grays.length - 1)], theme.surface, 0.1)}
                className="map-hit"
                {...hit({ value: formatDays(days), label: c.data.name, extra: `${Math.round((days / total) * 100)}% of placed time` })}
              />
              {angle > 0.5 && (
                <text x={Math.sin(mid) * r} y={-Math.cos(mid) * r + 3.5} textAnchor="middle" fontSize={10.5} fontWeight={600} fill={theme.name === 'light' ? '#ffffff' : '#141413'} pointerEvents="none">
                  {c.data.name.length > 12 ? c.data.name.slice(0, 11) + '…' : c.data.name}
                </text>
              )}
              {(c.children ?? []).map((k) => (
                <path
                  key={k.data.name}
                  d={outer(k) ?? undefined}
                  fill={k.data.color}
                  className="map-hit"
                  {...hit({ value: formatDays(k.value ?? 0), label: `${k.data.name} in ${c.data.name}` })}
                />
              ))}
            </g>
          );
        })}
        <text textAnchor="middle" y={-2} fontSize={20} fontWeight={700} fill={theme.ink}>{stats.countries.length}</text>
        <text textAnchor="middle" y={15} fontSize={10.5} fontWeight={500} fill={theme.ink3}>{stats.countries.length === 1 ? 'country' : 'countries'}</text>
      </svg>
      <Legend
        items={cats.map((c) => ({ ...c, off: false }))}
        onToggle={(id) => {
          if (doc.categories.some((c) => c.id === id)) useStore.getState().patchCategory(id, { hidden: true });
        }}
      />
      <p className="muted small">Tap a category to hide it everywhere; bring it back from the row of categories above.</p>
      {node}
    </div>
  );
}
