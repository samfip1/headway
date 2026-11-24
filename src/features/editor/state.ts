// The City Creator's state (CITY-001 to CITY-006): a draft CityConfig and what is picked on it. The draft is kept apart from
// any World. The map shows it through a preview world (stations only, no run), and only a playtest (CITY-005)
// makes a game of it. Every edit goes through `reduce`, so each one is a step undo can take back.
import { SCENARIO_PRESETS } from '@/content/balance';
import { verrow } from '@/content/cities/verrow';
import {
  MAX_NAME,
  MAX_VERTICES,
  MAX_WATER_POLYGONS,
  placementProblem,
  type Placement,
  validateCity,
} from '@/sim/city';
import { pointInPolygon, polygonSelfIntersects } from '@/sim/geometry';
import { rulesFor } from '@/sim/modes';
import type { CityConfig, PresetStation, Symbol, Vec, World } from '@/sim/types';
import { createWorld } from '@/sim/world';
import { begin, commit, type History, redo, undo } from './history';

export type Tool = 'select' | 'station' | 'water' | 'pan';
/** Stations by their place in the draft's list, which is also their spawn order. */
export type Selection = { kind: 'water'; index: number } | { kind: 'stations'; ids: number[] } | null;

/** What a press on the map landed on. */
export type EditorHit = { kind: 'station' | 'water'; index: number } | null;

/** What a tap on a hit picks. */
export const pickOf = (h: EditorHit): Selection =>
  h && (h.kind === 'station' ? { kind: 'stations', ids: [h.index] } : { kind: 'water', index: h.index });

export interface EditorState {
  history: History<CityConfig>;
  /** The draft as it was opened (or last saved): leaving with any other asks first. */
  saved: CityConfig;
  selection: Selection;
  /** It is in the map library (CITY-006): saving it again updates that map. */
  stored: boolean;
}

/** The map's settings other than its shape (CITY-004). */
export const SCENARIO_KEYS = [
  'tagline',
  'difficulty',
  'spacing',
  'start',
  'maxLines',
  'crossingSkin',
  'accent',
  'tideStrength',
] as const satisfies readonly (keyof CityConfig)[];
type ScenarioKey = (typeof SCENARIO_KEYS)[number];
/** Settings to change; `undefined` takes an optional one away (no tagline, no accent). */
export type ScenarioSet = { [K in ScenarioKey]?: CityConfig[K] | undefined };

export type Preset = keyof typeof SCENARIO_PRESETS | 'custom';

/** The difficulty preset the draft's values match, or 'custom' once any of them differs. */
export function presetOf(d: CityConfig): Preset {
  for (const [name, p] of Object.entries(SCENARIO_PRESETS) as [Preset, (typeof SCENARIO_PRESETS)['easy']][])
    if (
      (d.difficulty ?? 1) === p.difficulty &&
      d.maxLines === p.maxLines &&
      (Object.keys(p.start) as (keyof typeof p.start)[]).every((k) => d.start[k] === p.start[k])
    )
      return name;
  return 'custom';
}

export type Action =
  | { t: 'rename'; name: string }
  | { t: 'scenario'; set: ScenarioSet }
  | { t: 'water.add'; poly: Vec[] }
  /** A water area's new outline (a corner moved, added or taken away). */
  | { t: 'water.set'; index: number; poly: Vec[] }
  | { t: 'water.delete'; index: number }
  | { t: 'station.add'; pos: Vec; symbol: Symbol }
  | { t: 'stations.move'; ids: number[]; by: Vec }
  | { t: 'stations.delete'; ids: number[] }
  | { t: 'station.set'; index: number; symbol?: Symbol; week?: number }
  /** Moves a station to another place in the spawn order. */
  | { t: 'station.order'; index: number; to: number }
  | { t: 'select'; selection: Selection }
  | { t: 'undo' }
  | { t: 'redo' }
  /** This draft is now in the library: the one that was saved, which edits since may have moved on from. */
  | { t: 'saved'; draft: CityConfig };

/** A new map's id, which it keeps from when it's started: saving it, now or later, puts it in the library under
 *  this (CITY-006). Time and a random tail, in the city format's letters. */
export const newMapId = (): string =>
  `map-${Date.now().toString(36)}${Math.floor(Math.random() * 36 ** 4)
    .toString(36)
    .padStart(4, '0')}`;
/** Shift keeps stations to a grid this many world units apart (CITY-002). */
export const GRID = 10;

/** An empty map: Verrow's size, growth and starting stock, with no water, at the usual difficulty. */
export function blankDraft(): CityConfig {
  const { bounds, center, crossingSkin, start, maxLines, growth } = verrow;
  return structuredClone({
    id: newMapId(),
    name: 'New map',
    bounds,
    center,
    water: [],
    crossingSkin,
    start,
    maxLines,
    growth,
  });
}

/** A copy of a city to start from: one of the game's, which opens like any map of the player's own with nothing to
 *  unlock, or one of the player's (Duplicate in the library). */
export function copyOf(city: CityConfig): CityConfig {
  const copy = structuredClone(city);
  delete copy.unlock;
  return { ...copy, id: newMapId(), name: `Copy of ${city.name}`.slice(0, MAX_NAME) };
}

/** The editor on `draft`. `stored`: it's a map from the library, as saved. */
export function open(draft: CityConfig, stored = false): EditorState {
  return { history: begin(draft), saved: draft, selection: null, stored };
}

export const dirty = (s: EditorState): boolean => s.history.present !== s.saved;

/** The editor while its map is being playtested (CITY-005): the game plays its draft, and the editor opens on it
 *  again, history and all, when the player comes back. Memory only: a reload ends the playtest and loses it. */
export const parked: { state: EditorState | null } = { state: null };

/** The world the map draws: the draft's land, water and stations, with nothing running. Station n has id n + 1. */
export function previewWorld(draft: CityConfig): World {
  const w = createWorld(0, draft, rulesFor('classic'));
  for (const s of draft.stations ?? [])
    w.stations.push({
      id: w.nextId++,
      pos: { ...s.pos },
      symbol: s.symbol,
      bornTick: 0,
      waiting: [],
      interchange: false,
      crowd: 0,
      nextSpawnTick: 0,
    });
  return w;
}

/** The water polygon at a world point, the last drawn (the one on top) first. */
export function waterAt(draft: CityConfig, p: Vec): number | null {
  for (let i = draft.water.length - 1; i >= 0; i--) if (pointInPolygon(p, draft.water[i]!)) return i;
  return null;
}

/** What is wrong with where each station stands, by the game's own rules; both of two that are too close. */
export function stationProblems(
  city: Pick<CityConfig, 'bounds' | 'water'>,
  at: readonly Vec[],
): (Placement | null)[] {
  return at.map((p) => placementProblem(city, p, at));
}

/** A point kept on the map, in whole units, or on the grid. */
export function place(city: Pick<CityConfig, 'bounds'>, p: Vec, grid = false): Vec {
  const k = grid ? GRID : 1;
  const on = (v: number, max: number) => Math.min(max, Math.max(0, Math.round(v / k) * k));
  return { x: on(p.x, city.bounds.w), y: on(p.y, city.bounds.h) };
}

/** A shape the city format accepts: 3 to 512 corners, no two edges touching but neighbours (MAP-001). */
export const waterOk = (poly: readonly Vec[]): boolean =>
  poly.length >= 3 && poly.length <= MAX_VERTICES && !polygonSelfIntersects(poly);

/** A selection the draft no longer has (after an undo, say) is dropped. */
function still(draft: CityConfig, sel: Selection): Selection {
  if (sel?.kind === 'water') return sel.index < draft.water.length ? sel : null;
  const ids = sel?.ids.filter((i) => i < (draft.stations?.length ?? 0));
  return ids?.length ? { kind: 'stations', ids } : null;
}

const edit = (s: EditorState, next: CityConfig, selection = s.selection): EditorState => ({
  ...s,
  history: commit(s.history, next),
  selection: still(next, selection),
});

/** The draft with these stations; with none it goes back to generating them. */
function withStations(draft: CityConfig, stations: PresetStation[]): CityConfig {
  const next: CityConfig = { ...draft, stations };
  if (!stations.length) delete next.stations;
  return next;
}

export function reduce(s: EditorState, a: Action): EditorState {
  const draft = s.history.present;
  const stations = draft.stations ?? [];
  switch (a.t) {
    case 'rename': {
      const name = a.name.trim();
      return name && name !== draft.name ? edit(s, { ...draft, name }) : s;
    }
    case 'scenario': {
      const next = { ...draft, ...a.set } as CityConfig;
      for (const k of SCENARIO_KEYS) if (Object.hasOwn(a.set, k) && a.set[k] === undefined) delete next[k];
      // The line limit bounds the lines in hand at the start, so lowering it takes them down with it
      if (next.start.lines > next.maxLines) next.start = { ...next.start, lines: next.maxLines };
      // Only values the city format takes (MAP-001); a station a new spacing leaves too close is marked, not refused
      const r = validateCity(next, 'lenient');
      if (!r.ok && r.errors.some((e) => SCENARIO_KEYS.some((k) => e.path.split(/[.[]/)[0] === k))) return s;
      return JSON.stringify(next) === JSON.stringify(draft) ? s : edit(s, next);
    }
    // No edit makes water the city format would refuse (CITY-003)
    case 'water.add':
      if (draft.water.length >= MAX_WATER_POLYGONS || !waterOk(a.poly)) return s;
      return edit(
        s,
        { ...draft, water: [...draft.water, a.poly] },
        { kind: 'water', index: draft.water.length },
      );
    case 'water.set':
      if (!draft.water[a.index] || !waterOk(a.poly)) return s;
      return edit(s, { ...draft, water: draft.water.with(a.index, a.poly) });
    case 'water.delete':
      return edit(s, { ...draft, water: draft.water.filter((_, i) => i !== a.index) }, null);
    case 'station.add': {
      const week = stations.at(-1)?.week ?? 1; // with the one before it
      const next = withStations(draft, [...stations, { pos: place(draft, a.pos), symbol: a.symbol, week }]);
      return edit(s, next, { kind: 'stations', ids: [stations.length] });
    }
    case 'stations.move': {
      if (!a.by.x && !a.by.y) return s;
      const moved = stations.map((st, i) =>
        a.ids.includes(i) ? { ...st, pos: place(draft, { x: st.pos.x + a.by.x, y: st.pos.y + a.by.y }) } : st,
      );
      return edit(s, withStations(draft, moved));
    }
    case 'stations.delete':
      return edit(
        s,
        withStations(
          draft,
          stations.filter((_, i) => !a.ids.includes(i)),
        ),
        null,
      );
    case 'station.set': {
      const st = stations[a.index];
      if (!st) return s;
      const next = { ...st, ...(a.symbol && { symbol: a.symbol }), ...(a.week && { week: a.week }) };
      if (next.symbol === st.symbol && next.week === st.week) return s;
      return edit(s, withStations(draft, stations.with(a.index, next)));
    }
    case 'station.order': {
      const st = stations[a.index];
      if (!st || a.to === a.index || a.to < 0 || a.to >= stations.length) return s;
      const rest = stations.filter((_, i) => i !== a.index);
      const next = withStations(draft, [...rest.slice(0, a.to), st, ...rest.slice(a.to)]);
      return edit(s, next, { kind: 'stations', ids: [a.to] });
    }
    case 'select':
      return { ...s, selection: still(draft, a.selection) };
    case 'saved':
      return { ...s, saved: a.draft, stored: true };
    case 'undo':
    case 'redo': {
      const history = (a.t === 'undo' ? undo : redo)(s.history);
      return { ...s, history, selection: still(history.present, s.selection) };
    }
  }
}
