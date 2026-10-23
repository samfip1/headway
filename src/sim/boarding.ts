// What happens at a stop (ROUTE-002/003, tech spec §7.5): riders get off, then waiting passengers get on.
// The train's state is (station, line, dir after any terminus turn).
import { CAR_CAPACITY, DWELL_BASE, LOCO_CAPACITY, TRAIN_ACCEL, TRAIN_CRUISE_SPEED } from '@/content/balance';
import { secondsToTicks } from './clock';
import { legsFor } from './line-geometry';
import { transferStations } from './network';
import { moveWhere } from './queues';
import { changeIsBetter, isOptimal } from './routing';
import { lineStats, stationStats } from './stats';
import type { Line, SimEvent, Station, Train, World } from './types';

export const trainCapacity = (t: Train): number => LOCO_CAPACITY + CAR_CAPACITY * t.cars;

/**
 * Seconds for one full cycle of a line (out and back, or once round a loop): each leg on the trains' own profile,
 * accelerate–cruise–brake (or accelerate–brake when too short to reach cruise), plus a base dwell per stop.
 */
export function cycleSeconds(w: World, line: Line): number {
  const g = legsFor(w, line.id)!;
  const at = [...g.stopAt, ...(line.loop ? [g.cum[g.cum.length - 1]!] : [])];
  const [v, a] = [TRAIN_CRUISE_SPEED, TRAIN_ACCEL];
  let t = 0;
  for (let i = 1; i < at.length; i++) {
    const d = at[i]! - at[i - 1]!;
    t += (d >= (v * v) / a ? d / v + v / a : 2 * Math.sqrt(d / a)) + DWELL_BASE;
  }
  return line.loop ? t : 2 * t;
}

/**
 * Riders bound for this station's symbol are delivered (one `delivered` event for the stop); riders whose route
 * is now strictly cheaper by changing line here get off and join the front of the queue; everyone else stays.
 * Returns how many got off, for the dwell time.
 */
export function unloadAt(w: World, t: Train, station: Station, ev: SimEvent[]): number {
  const line = t.line!;
  const delivered = moveWhere(t.riders, null, (p) => p.dest === station.symbol);
  if (delivered) {
    w.stats.delivered += delivered;
    stationStats(w, station.id).delivered += delivered;
    lineStats(w, line).deliveries += delivered;
    ev.push({ tick: w.tick, e: 'delivered', station: station.id, n: delivered, line });
  }
  // Anti-ping-pong (ROUTE-004): aboard over 2 full cycles of the line means no progress (a route on it takes
  // under one), so get off at the next station where lines meet and let the table try again from there.
  const l = w.lines.find((x) => x.id === line);
  const stale =
    l && transferStations(w).includes(station.id)
      ? w.tick - 2 * secondsToTicks(cycleSeconds(w, l))
      : -Infinity;
  const changing = moveWhere(
    t.riders,
    station.waiting,
    (p) => changeIsBetter(w, station.id, line, t.dir, p.dest) || (p.boardTick ?? Infinity) < stale,
    Infinity,
    true,
  );
  w.stats.transfers += changing;
  if (changing) ev.push({ tick: w.tick, e: 'alighted', train: t.id, station: station.id, n: changing });
  return delivered + changing;
}

/**
 * Waiting passengers board, first in first out, if this train (heading `dir`, already turned at a terminus) is on a
 * cheapest route to their symbol, until it is full. The rest keep their places. Returns how many boarded.
 */
export function boardAt(w: World, t: Train, station: Station, ev: SimEvent[]): number {
  const line = t.line!;
  const n = moveWhere(
    station.waiting,
    t.riders,
    (p) => isOptimal(w, station.id, line, t.dir, p.dest),
    trainCapacity(t) - t.riders.length,
  );
  for (let i = t.riders.length - n; i < t.riders.length; i++) t.riders[i]!.boardTick = w.tick;
  lineStats(w, line).riders += n;
  if (n) ev.push({ tick: w.tick, e: 'boarded', train: t.id, station: station.id, n });
  return n;
}
