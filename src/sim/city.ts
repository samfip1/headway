// City config validator (MAP-001). Share links and the editor feed it untrusted JSON, so it never throws,
// enforces size caps, and returns a freshly built object: unknown keys (including __proto__) are never copied.
import {
  BOUNDS_MARGIN,
  MIN_STATION_SPACING,
  STATION_CAP,
  STATION_SPACING_RANGE,
  TIDE_STRENGTH_MAX,
} from '@/content/balance';
import { dist2, inWater, polygonSelfIntersects } from './geometry';
import { TIDE_PHASES } from './tides';
import {
  AMBIENT_HUM,
  AMBIENT_LAYERS,
  type CityConfig,
  type PresetStation,
  type Symbol,
  type TideFactors,
  type TideRow,
  type TideTable,
  type Vec,
} from './types';

export interface CityError {
  path: string;
  message: string;
}
export type CityResult = { ok: true; city: CityConfig } | { ok: false; errors: CityError[] };

// Validation caps: limits on input size, not gameplay tuning.
export const MAX_WATER_POLYGONS = 64;
export const MAX_VERTICES = 512;
const MAX_SIZE = 20_000; // world units per side
export const MAX_NAME = 40;
const MAX_TAGLINE = 80;
const MAX_TIDE = 10; // the most a tide can multiply a rate or a pull by
const MAX_PRESET_WEEK = 99;
const TIDE_ROWS: readonly TideRow[] = [...TIDE_PHASES, 'weekend'];
export const MAX_START = { lines: 7, locos: 20, cars: 20, crossings: 20, interchanges: 10 } as const;
export const MAX_LINES = 7;
/** How far `difficulty` may scale a city's station and passenger rates. */
export const DIFFICULTY_RANGE = { min: 0.25, max: 4 } as const;
export const LANDMARKS: readonly Symbol[] = ['hos', 'uni', 'sta', 'air', 'prk', 'hbr'];
/** Every symbol, in a fixed order (common first) that tables and weighted picks index by. */
export const SYMBOLS: readonly Symbol[] = ['res', 'off', 'ret', ...LANDMARKS];
const TOP_KEYS = [
  'id',
  'name',
  'bounds',
  'center',
  'water',
  'crossingSkin',
  'start',
  'maxLines',
  'growth',
  'landmarkZones',
  'stations',
  'landmarkChance',
  'difficulty',
  'spacing',
  'tides',
  'tideStrength',
  'tagline',
  'accent',
  'ambient',
  'unlock',
];

/** Closer to the city's edge than a station may stand (STATION-001). */
export const nearEdge = ({ w, h }: CityConfig['bounds'], p: Vec): boolean =>
  p.x < BOUNDS_MARGIN || p.y < BOUNDS_MARGIN || p.x > w - BOUNDS_MARGIN || p.y > h - BOUNDS_MARGIN;

export type Placement = 'edge' | 'water' | 'close';

/** The least distance between two of a city's stations. */
export const spacingOf = (city: Pick<CityConfig, 'spacing'>): number => city.spacing ?? MIN_STATION_SPACING;

/**
 * Why a station can't stand at `p` with `others` already there, or null if it can. The same rules as the game's
 * own placement (map.ts): BOUNDS_MARGIN from the edge, out of the water, the city's spacing from any other. The
 * validator holds preset stations to them, and the editor shows them as the map is drawn.
 */
export function placementProblem(
  city: Pick<CityConfig, 'bounds' | 'water' | 'spacing'>,
  p: Vec,
  others: readonly Vec[],
): Placement | null {
  if (nearEdge(city.bounds, p)) return 'edge';
  const sp = spacingOf(city);
  const s2 = sp * sp;
  for (const q of others) if (q !== p && dist2(p, q) < s2) return 'close';
  return inWater(p, city.water) ? 'water' : null;
}

const placementRule = (why: Placement, spacing: number): string =>
  why === 'edge'
    ? `must be at least ${BOUNDS_MARGIN} from the edge`
    : why === 'water'
      ? 'must not be in water'
      : `must be at least ${spacing} from the stations before it`;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Check an untrusted city. 'strict' (share links) rejects unknown keys; 'lenient' (own saves) ignores them.
 * @example
 * const r = validateCity(JSON.parse(text));
 * if (!r.ok) show(r.errors[0].path, r.errors[0].message);
 */
export function validateCity(input: unknown, strictness: 'strict' | 'lenient' = 'strict'): CityResult {
  const errors: CityError[] = [];
  const err = (path: string, message: string) => void errors.push({ path, message });

  const obj = (v: unknown, path: string, keys: readonly string[]): Obj | null => {
    if (!isObj(v)) return (err(path, 'must be an object'), null);
    if (strictness === 'strict')
      for (const k of Object.keys(v)) if (!keys.includes(k)) err(path ? `${path}.${k}` : k, 'unknown key');
    return v;
  };
  const num = (v: unknown, path: string, min: number, max: number, integer = false): number => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return (err(path, 'must be a finite number'), 0);
    if (integer && !Number.isInteger(v)) return (err(path, 'must be a whole number'), 0);
    if (v < min || v > max) return (err(path, `must be between ${min} and ${max}`), 0);
    return v;
  };
  const str = (v: unknown, path: string, pattern: RegExp, rule: string): string => {
    if (typeof v !== 'string' || !pattern.test(v)) return (err(path, rule), '');
    return v;
  };

  const c = obj(input, '', TOP_KEYS);
  if (!c) return { ok: false, errors };

  const id = str(c.id, 'id', /^[a-z0-9-]{1,40}$/, 'must be 1–40 characters: a–z, 0–9 or -');
  const name = str(c.name, 'name', new RegExp(`^.{1,${MAX_NAME}}$`, 'u'), `must be 1–${MAX_NAME} characters`);

  const b = obj(c.bounds, 'bounds', ['w', 'h']);
  const bounds = {
    w: b ? num(b.w, 'bounds.w', 100, MAX_SIZE) : 0,
    h: b ? num(b.h, 'bounds.h', 100, MAX_SIZE) : 0,
  };

  // A point inside the bounds; `bounds` is 0×0 when they were invalid, so the bounds error is the only one reported.
  const point = (v: unknown, path: string): Vec | null => {
    const p = obj(v, path, ['x', 'y']);
    if (!p) return null;
    const before = errors.length;
    const x = num(p.x, `${path}.x`, -Infinity, Infinity);
    const y = num(p.y, `${path}.y`, -Infinity, Infinity);
    if (errors.length > before) return null;
    if (bounds.w > 0 && bounds.h > 0 && (x < 0 || y < 0 || x > bounds.w || y > bounds.h)) {
      return (err(path, `must lie inside the bounds (0,0)–(${bounds.w},${bounds.h})`), null);
    }
    return { x, y };
  };
  const polygon = (v: unknown, path: string): Vec[] | null => {
    if (!Array.isArray(v)) return (err(path, 'must be a list of points'), null);
    if (v.length < 3 || v.length > MAX_VERTICES)
      return (err(path, `must have 3–${MAX_VERTICES} points`), null);
    const pts = v.map((p, i) => point(p, `${path}[${i}]`));
    if (pts.some((p) => p === null)) return null;
    if (polygonSelfIntersects(pts as Vec[])) return (err(path, 'edges must not cross each other'), null);
    return pts as Vec[];
  };

  const center = point(c.center, 'center') ?? { x: 0, y: 0 };

  const water: Vec[][] = [];
  if (!Array.isArray(c.water)) err('water', 'must be a list of polygons');
  else if (c.water.length > MAX_WATER_POLYGONS)
    err('water', `must have at most ${MAX_WATER_POLYGONS} polygons`);
  else
    c.water.forEach((p, i) => {
      const poly = polygon(p, `water[${i}]`);
      if (poly) water.push(poly);
    });

  const spacing =
    c.spacing === undefined
      ? undefined
      : num(c.spacing, 'spacing', STATION_SPACING_RANGE.min, STATION_SPACING_RANGE.max);

  // Preset stations (CITY-002): no more than a city ever shows, each where the game could have put it
  let stations: PresetStation[] | undefined;
  if (c.stations !== undefined) {
    if (!Array.isArray(c.stations)) err('stations', 'must be a list');
    else if (c.stations.length > STATION_CAP) err('stations', `must have at most ${STATION_CAP}`);
    else {
      const list: PresetStation[] = (stations = []);
      c.stations.forEach((v, i) => {
        const path = `stations[${i}]`;
        const s = obj(v, path, ['pos', 'symbol', 'week']);
        if (!s) return;
        const pos = point(s.pos, `${path}.pos`);
        const symbol = SYMBOLS.find((x) => x === s.symbol);
        if (!symbol) err(`${path}.symbol`, `must be one of ${SYMBOLS.join(', ')}`);
        const week = num(s.week, `${path}.week`, 1, MAX_PRESET_WEEK, true);
        if (!pos || !symbol) return;
        const why = placementProblem(
          { bounds, water, ...(spacing && { spacing }) },
          pos,
          list.map((x) => x.pos),
        );
        if (why) err(`${path}.pos`, placementRule(why, spacing || MIN_STATION_SPACING));
        list.push({ pos, symbol, week });
      });
    }
  }

  const crossingSkin = c.crossingSkin === 'bridge' || c.crossingSkin === 'tunnel' ? c.crossingSkin : 'bridge';
  if (c.crossingSkin !== crossingSkin) err('crossingSkin', "must be 'bridge' or 'tunnel'");

  const maxLines = num(c.maxLines, 'maxLines', 1, MAX_LINES, true);
  const s = obj(c.start, 'start', Object.keys(MAX_START));
  const start = { lines: 0, locos: 0, cars: 0, crossings: 0, interchanges: 0 };
  if (s) {
    for (const k of Object.keys(MAX_START) as (keyof typeof MAX_START)[]) {
      start[k] = num(s[k], `start.${k}`, k === 'lines' ? 1 : 0, MAX_START[k], true);
    }
    if (maxLines > 0 && start.lines > maxLines) err('start.lines', `must not exceed maxLines (${maxLines})`);
  }

  const g = obj(c.growth, 'growth', ['r0', 'rPerWeek']);
  const growth = {
    r0: g ? num(g.r0, 'growth.r0', 1, MAX_SIZE) : 0,
    rPerWeek: g ? num(g.rPerWeek, 'growth.rPerWeek', 0, MAX_SIZE) : 0,
  };

  let landmarkZones: CityConfig['landmarkZones'];
  if (c.landmarkZones !== undefined) {
    const z = obj(c.landmarkZones, 'landmarkZones', LANDMARKS);
    if (z) {
      landmarkZones = {};
      for (const sym of LANDMARKS) {
        if (z[sym] === undefined) continue;
        const poly = polygon(z[sym], `landmarkZones.${sym}`);
        if (poly) landmarkZones[sym] = poly;
      }
    }
  }

  const difficulty =
    c.difficulty === undefined
      ? undefined
      : num(c.difficulty, 'difficulty', DIFFICULTY_RANGE.min, DIFFICULTY_RANGE.max);
  const tideStrength =
    c.tideStrength === undefined ? undefined : num(c.tideStrength, 'tideStrength', 0, TIDE_STRENGTH_MAX);
  const landmarkChance =
    c.landmarkChance === undefined ? undefined : num(c.landmarkChance, 'landmarkChance', 0, 1);
  // What opens the city (PERSIST-004): one game delivering n, or a run of so many weeks
  let unlock: CityConfig['unlock'];
  if (c.unlock !== undefined) {
    const u = obj(c.unlock, 'unlock', ['kind', 'n', 'weeks']);
    if (u?.kind === 'deliver') unlock = { kind: 'deliver', n: num(u.n, 'unlock.n', 1, 1e6, true) };
    else if (u?.kind === 'survive')
      unlock = { kind: 'survive', weeks: num(u.weeks, 'unlock.weeks', 1, 100, true) };
    else if (u) err('unlock.kind', 'must be deliver or survive');
  }
  // Commute Tides (TIDES-001): every row of both halves, each a factor per symbol and one for the others
  let tides: TideTable | undefined;
  if (c.tides !== undefined) {
    const t = obj(c.tides, 'tides', ['spawn', 'dest']);
    const half = (kind: 'spawn' | 'dest') => {
      const rows = obj(t?.[kind], `tides.${kind}`, TIDE_ROWS);
      const out = {} as TideTable['spawn'];
      for (const row of TIDE_ROWS) {
        const path = `tides.${kind}.${row}`;
        const r = rows && obj(rows[row], path, ['others', 'by']);
        if (!r) continue;
        const f: TideFactors = {};
        if (r.others !== undefined) f.others = num(r.others, `${path}.others`, 0, MAX_TIDE);
        if (r.by !== undefined) {
          const by = obj(r.by, `${path}.by`, SYMBOLS);
          if (by) {
            f.by = {};
            for (const sym of SYMBOLS)
              if (by[sym] !== undefined) f.by[sym] = num(by[sym], `${path}.by.${sym}`, 0, MAX_TIDE);
          }
        }
        out[row] = f;
      }
      return out;
    };
    if (t) tides = { spawn: half('spawn'), dest: half('dest') };
  }
  const tagline =
    c.tagline === undefined
      ? undefined
      : str(
          c.tagline,
          'tagline',
          new RegExp(`^.{1,${MAX_TAGLINE}}$`, 'u'),
          `must be 1–${MAX_TAGLINE} characters`,
        );
  const accent =
    c.accent === undefined ? undefined : str(c.accent, 'accent', /^[a-z0-9-]{1,40}$/, 'must be a token name');
  let ambient: CityConfig['ambient'];
  if (c.ambient !== undefined) {
    const a = obj(c.ambient, 'ambient', ['layer', 'hum']);
    const layer = AMBIENT_LAYERS.find((l) => l === a?.layer);
    if (a && !layer) err('ambient.layer', `must be one of ${AMBIENT_LAYERS.join(', ')}`);
    if (layer) ambient = { layer };
    if (ambient && a!.hum !== undefined)
      ambient.hum = num(a!.hum, 'ambient.hum', AMBIENT_HUM.min, AMBIENT_HUM.max);
  }
  if (errors.length) return { ok: false, errors };
  const city: CityConfig = { id, name, bounds, center, water, crossingSkin, start, maxLines, growth };
  if (landmarkZones) city.landmarkZones = landmarkZones;
  if (stations) city.stations = stations;
  if (landmarkChance !== undefined) city.landmarkChance = landmarkChance;
  if (difficulty !== undefined) city.difficulty = difficulty;
  if (spacing !== undefined) city.spacing = spacing;
  if (tides) city.tides = tides;
  if (tideStrength !== undefined) city.tideStrength = tideStrength;
  if (tagline !== undefined) city.tagline = tagline;
  if (accent !== undefined) city.accent = accent;
  if (ambient) city.ambient = ambient;
  if (unlock) city.unlock = unlock;
  return { ok: true, city };
}
