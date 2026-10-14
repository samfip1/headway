// Station placement and spawning (STATION-001/002, tech spec §7.2). Rejection sampling on the `map` stream, no trig.
// Everything here depends only on the seed and the clock, never on the player's lines: everyone on a seed gets
// the same city (product spec, D-30).
import {
  COMMON_SYMBOL_WEIGHTS,
  FIRST_STATIONS_RETRIES,
  FIRST_STATIONS_SPACING,
  LANDMARK_CHANCE_PER_WEEK,
  LANDMARK_UNLOCK_WEEK,
  MAX_RADIUS_EXPANSIONS,
  PLACEMENT_ATTEMPTS,
  RADIUS_EXPANSION,
  STATION_CAP,
  stationInterval,
  STATION_INTERVAL_JITTER,
} from '@/content/balance';
import { LANDMARKS, nearEdge, spacingOf } from './city';
import { clockOf, secondsToTicks } from './clock';
import { bbox, dist2, inWater, pointInPolygon } from './geometry';
import { nextPassengerTick } from './passengers';
import { float, jitter, u32, weighted } from './rng';
import type { PresetStation, SimEvent, Symbol, Vec, World } from './types';

/** How far from the centre stations may appear this week: r0 in week 1, then rPerWeek wider each week. */
export function growthRadius(w: World): number {
  return w.city.growth.r0 + w.city.growth.rPerWeek * (clockOf(w.tick).week - 1);
}

/** Whether a station could stand at p, anywhere on the map: Zen's added and moved stations (MODE-002). */
export function standsAt(w: Readonly<World>, p: Vec, except?: number): boolean {
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
  const others = except === undefined ? w.stations : w.stations.filter((s) => s.id !== except);
  return fits({ ...w, stations: others } as World, p, Infinity, spacingOf(w.city), []);
}

/** Whether a station could stand at p. Cheapest checks first; water last. Lines play no part (D-30). */
function fits(w: World, p: Vec, radius: number, spacing: number, taken: readonly Vec[]): boolean {
  const { bounds, center } = w.city;
  if (dist2(p, center) > radius * radius) return false;
  if (nearEdge(bounds, p)) return false;
  const s2 = spacing * spacing;
  for (const s of w.stations) if (dist2(p, s.pos) < s2) return false;
  for (const q of taken) if (dist2(p, q) < s2) return false;
  return !inWater(p, w.city.water);
}

/** Up to PLACEMENT_ATTEMPTS samples per radius, widening it MAX_RADIUS_EXPANSIONS times when `grow`. */
function search(
  w: World,
  radius: number,
  grow: boolean,
  spacing: number,
  taken: readonly Vec[],
  zone?: readonly Vec[],
): Vec | null {
  const r = w.rng.map;
  const box = zone && bbox(zone);
  const { center: c } = w.city;
  for (let e = 0; e <= MAX_RADIUS_EXPANSIONS; e++, radius *= grow ? RADIUS_EXPANSION : 1) {
    for (let i = 0; i < PLACEMENT_ATTEMPTS; i++) {
      const p = box
        ? { x: box.minX + float(r) * (box.maxX - box.minX), y: box.minY + float(r) * (box.maxY - box.minY) }
        : { x: c.x + (float(r) * 2 - 1) * radius, y: c.y + (float(r) * 2 - 1) * radius };
      if ((!zone || pointInPolygon(p, zone)) && fits(w, p, radius, spacing, taken)) return p;
    }
  }
  return null;
}

/**
 * Where a new station goes, or null with a `spawnSkipped` event when nothing fits. A landmark tries its zone
 * first (still within the growth radius), then anywhere.
 * @example
 * const pos = placeStation(w, 'res', ev); // STATION-002 builds the Station
 */
export function placeStation(w: World, symbol: Symbol, ev: SimEvent[]): Vec | null {
  const zone = w.city.landmarkZones?.[symbol];
  const radius = growthRadius(w);
  const spacing = spacingOf(w.city);
  const p = (zone && search(w, radius, true, spacing, [], zone)) ?? search(w, radius, true, spacing, []);
  if (!p) ev.push({ tick: w.tick, e: 'spawnSkipped', symbol });
  return p;
}

/**
 * The opening residential, office and retail positions, in that order: within r0, twice the usual spacing
 * apart. Placed one at a time, two bad picks can leave no room for the third, so the trio restarts (up to
 * FIRST_STATIONS_RETRIES times). Throws if it never fits: a bug in the city, not in play.
 */
export function placeFirstStations(w: World): [Vec, Vec, Vec] {
  for (let attempt = 0; attempt < FIRST_STATIONS_RETRIES; attempt++) {
    const taken: Vec[] = [];
    while (taken.length < 3) {
      const p = search(w, w.city.growth.r0, false, spacingOf(w.city) * FIRST_STATIONS_SPACING, taken);
      if (!p) break;
      taken.push(p);
    }
    if (taken.length === 3) return taken as [Vec, Vec, Vec];
  }
  throw new Error(`city '${w.city.id}' has no room for its opening stations`);
}

/**
 * The symbol for the next spawn. Always 3 draws: a landmark roll, a landmark pick and a common symbol. The first
 * spawn of each week from LANDMARK_UNLOCK_WEEK rolls for one of the landmarks the city does not have yet.
 */
function nextSymbol(w: World): Symbol {
  const r = w.rng.map;
  const roll = float(r);
  const which = u32(r);
  const common = weighted(r, COMMON_SYMBOL_WEIGHTS);
  const week = clockOf(w.tick).week;
  const firstThisWeek = clockOf(w.stations[w.stations.length - 1]!.bornTick).week < week;
  const unused = LANDMARKS.filter((sym) => !w.stations.some((s) => s.symbol === sym));
  const chance = w.city.landmarkChance ?? LANDMARK_CHANCE_PER_WEEK;
  const landmark = week >= LANDMARK_UNLOCK_WEEK && firstThisWeek && roll < chance;
  return landmark && unused.length ? unused[which % unused.length]! : common;
}

export function addStation(w: World, symbol: Symbol, pos: Vec, ev: SimEvent[]): void {
  const id = w.nextId++;
  const s = {
    id,
    pos,
    symbol,
    bornTick: w.tick,
    waiting: [],
    interchange: false,
    crowd: 0,
    nextSpawnTick: 0,
  };
  s.nextSpawnTick = nextPassengerTick(w, symbol);
  w.stations.push(s);
  w.netVersion++; // the derived caches index stations (D-27)
  ev.push({ tick: w.tick, e: 'stationSpawned', station: id });
}

/** A map's own stations (CITY-002), in their order: the first three together to open, then one a time, each no
 *  sooner than its week. Once they've all appeared, no more come. */
function spawnPresets(w: World, presets: readonly PresetStation[], ev: SimEvent[]): void {
  let n = w.presetNext ?? 0;
  const week = clockOf(w.tick).week;
  const last = n === 0 ? 3 : n + 1;
  for (; n < last && n < presets.length && (n < 3 || presets[n]!.week <= week); n++)
    addStation(w, presets[n]!.symbol, { ...presets[n]!.pos }, ev);
  w.presetNext = n;
}

/** The spawn system: the opening trio, then one station per interval until STATION_CAP. */
export function spawnStations(w: World, ev: SimEvent[]): void {
  if (w.tick < w.nextStationTick || w.stations.length >= STATION_CAP) return;
  if (w.city.stations?.length) spawnPresets(w, w.city.stations, ev);
  else if (!w.stations.length) {
    const [res, off, ret] = placeFirstStations(w);
    addStation(w, 'res', res, ev);
    addStation(w, 'off', off, ev);
    addStation(w, 'ret', ret, ev);
  } else {
    const symbol = nextSymbol(w);
    const pos = placeStation(w, symbol, ev);
    if (pos) addStation(w, symbol, pos, ev);
  }
  const seconds = jitter(
    w.rng.map,
    stationInterval(clockOf(w.tick).week) / (w.city.difficulty ?? 1),
    STATION_INTERVAL_JITTER,
  );
  w.nextStationTick = w.tick + secondsToTicks(seconds);
}
