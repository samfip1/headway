// Passengers appear at stations over time (PASS-001, FR-PAX-01). Driven only by the `demand` stream and the
// clock, never by the player: everyone on a seed meets the same passengers (D-30).
import { LANDMARK_DEST_WEIGHT, PASSENGER_INTERVAL_JITTER, passengerInterval } from '@/content/balance';
import { clockOf, NEVER, secondsToTicks, TICKS_PER_WEEK } from './clock';
import { SYMBOLS } from './city';
import { float, jitter } from './rng';
import { stationStats } from './stats';
import { tideFactor, tideSpan } from './tides';
import type { Symbol, World } from './types';

/** Seconds between passengers at a station before the tides: the week's curve / (difficulty · demandScale). */
export const passengerSeconds = (w: World): number =>
  passengerInterval(clockOf(w.tick).week) /
  ((w.city.difficulty ?? 1) * w.rules.demandScale * (w.zenDemand ?? 1));

/** How far ahead a station's next passenger can be put before it counts as never: a year of game weeks. */
const HORIZON = 52 * TICKS_PER_WEEK;

/**
 * The tick `ticks` of the station's own time after `from`. With tides on, that time runs at the symbol's spawn factor
 * (TIDES-002): twice as fast in a ×2 rush, half as fast at night, part of the day by part. So a passenger is due as
 * many times more often in a part as its factor says, however long the gap. With tides off it is the clock's.
 */
function tideTime(w: World, symbol: Symbol, from: number, ticks: number): number {
  if (!w.rules.tides || ticks <= 0) return from + ticks;
  // ponytail: walks the parts one by one, a few per passenger; skip whole weeks if a slider ever makes gaps of months
  for (let t = from; t - from < HORIZON;) {
    const f = tideFactor(w, 'spawn', symbol, t);
    const turn = tideSpan(t).to;
    if (f * (turn - t) >= ticks) return t + Math.ceil(ticks / f);
    ticks -= f * (turn - t);
    t = turn;
  }
  return NEVER; // a table that stops this district for good
}

/**
 * The tick of a station's next passenger: one interval from now, ±30 %, in the station's tide time. NEVER when demand
 * is off (Zen): the interval is then infinite, and Infinity would not survive a JSON save. Always one `demand` draw.
 */
export function nextPassengerTick(w: World, symbol: Symbol): number {
  const f = jitter(w.rng.demand, 1, PASSENGER_INTERVAL_JITTER);
  const s = passengerSeconds(w);
  return s > 0 && Number.isFinite(s) ? tideTime(w, symbol, w.tick, secondsToTicks(s * f)) : NEVER;
}

const ORDER = SYMBOLS; // fixed, so picks are deterministic
const weightCache = new WeakMap<World, { version: number; weights: number[] }>();

/** Base pull of each symbol in ORDER: √(stations) for common symbols, LANDMARK_DEST_WEIGHT for a landmark, 0 if absent. */
function destWeights(w: World): number[] {
  const hit = weightCache.get(w);
  if (hit && hit.version === w.netVersion) return hit.weights; // a station spawn bumps netVersion (D-27)
  const weights = ORDER.map((sym, i) => {
    const n = w.stations.filter((s) => s.symbol === sym).length;
    return n === 0 ? 0 : i < 3 ? Math.sqrt(n) : LANDMARK_DEST_WEIGHT;
  });
  weightCache.set(w, { version: w.netVersion, weights });
  return weights;
}

/**
 * Where a new passenger from a station of symbol `origin` wants to go: a weighted pick over the other symbols on
 * the map, or undefined if there are none. Always exactly one `demand` draw.
 */
export function pickDestination(w: World, origin: Symbol, tick: number): Symbol | undefined {
  const r = float(w.rng.demand);
  const weights = destWeights(w);
  let total = 0;
  for (let i = 0; i < ORDER.length; i++)
    if (ORDER[i] !== origin) total += weights[i]! * tideFactor(w, 'dest', ORDER[i]!, tick);
  if (!(total > 0)) return undefined;
  let left = r * total;
  let last: Symbol | undefined;
  for (let i = 0; i < ORDER.length; i++) {
    const weight = ORDER[i] === origin ? 0 : weights[i]! * tideFactor(w, 'dest', ORDER[i]!, tick);
    if (weight <= 0) continue;
    last = ORDER[i];
    if ((left -= weight) < 0) return last;
  }
  return last; // only through rounding at the very top of the range
}

/**
 * The spawn system: each station whose time has come gets a passenger bound for another symbol (none if the city
 * has no other), then its next time. Stations go in id order, 2 `demand` draws each, so the stream never shifts.
 */
export function spawnPassengers(w: World): void {
  if (!(w.rules.demandScale > 0)) return; // Zen: demand is off for the whole game, so no stream to keep aligned
  for (const s of w.stations) {
    if (w.tick < s.nextSpawnTick) continue;
    const dest = pickDestination(w, s.symbol, w.tick);
    if (dest) {
      s.waiting.push({ id: w.nextId++, dest, origin: s.id, bornTick: w.tick });
      w.stats.spawned++;
      stationStats(w, s.id).spawned++;
    }
    s.nextSpawnTick = nextPassengerTick(w, s.symbol);
  }
}
