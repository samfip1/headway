// Trains: placement, train.add, position, movement (TRAIN-001/002/003, tech spec §7.6, FR-TRAIN-01/03) and
// staying valid through line edits (TRAIN-004, tech spec §7.7). A train's `dist` is its distance along the whole
// drawn line from stop 0 (or along its detour, while it has one); the stop it heads for is derived.
import {
  BULLET_ACCEL,
  BULLET_CRUISE_SPEED,
  CORRIDOR_OFFSET,
  DT,
  DWELL_BASE,
  DWELL_PER_PASSENGER,
  INTERCHANGE_DWELL_FACTOR,
  LOCO_CAPACITY,
  NEW_TRAIN_DWELL,
  SHUNT_SECONDS,
  TRAIN_ACCEL,
  TRAIN_CRUISE_SPEED,
} from '@/content/balance';
import { boardAt, trainCapacity, unloadAt } from './boarding';
import { dist2 } from './geometry';
import { canSpend, carsHeld, refund, spend } from './inventory';
import { legsFor, type LineGeometry } from './line-geometry';
import { moveWhere } from './queues';
import { lineStats } from './stats';
import type { Command, Id, Line, RejectReason, SimEvent, Station, Train, Vec, World } from './types';

function lineOf(w: World, id: Id | null): Line | undefined {
  for (const l of w.lines) if (l.id === id) return l;
  return undefined;
}

const totalOf = (g: LineGeometry) => g.cum[g.cum.length - 1]!;

/** The point `d` along the geometry (clamped to the line), written into `out`: no allocation. */
function pointAt(g: LineGeometry, d: number, out: Vec): Vec {
  d = Math.min(Math.max(d, 0), totalOf(g));
  let lo = 0;
  let hi = g.cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (g.cum[mid]! <= d) lo = mid;
    else hi = mid;
  }
  const span = g.cum[hi]! - g.cum[lo]!;
  const f = span > 0 ? (d - g.cum[lo]!) / span : 0;
  out.x = g.pts[2 * lo]! + (g.pts[2 * hi]! - g.pts[2 * lo]!) * f;
  out.y = g.pts[2 * lo + 1]! + (g.pts[2 * hi + 1]! - g.pts[2 * lo + 1]!) * f;
  return out;
}

// ponytail: rebuilt on each use (a few per tick at most, and only just after an edit); cache it if that changes.
/** A detour's track (flat x,y pairs) as a geometry `dist` runs along. The renderer draws detouring trains on it. */
export function detourGeometry(flat: number[]): LineGeometry {
  const pts = Float64Array.from(flat.length >= 4 ? flat : [...flat, ...flat]); // a lone point: length 0
  const cum = new Float64Array(pts.length / 2);
  for (let i = 1; i < cum.length; i++)
    cum[i] =
      cum[i - 1]! +
      Math.sqrt(dist2({ x: pts[2 * i]!, y: pts[2 * i + 1]! }, { x: pts[2 * i - 2]!, y: pts[2 * i - 1]! }));
  return { pts, cum, stopAt: [0, cum[cum.length - 1]!] };
}

/** Where a train is, on its line's drawn geometry or its detour. Shared by the sim, the renderer and hit tests. */
export function trainPos(w: World, t: Train): Vec {
  if (t.detour) return pointAt(detourGeometry(t.detour), t.dist, { x: 0, y: 0 });
  const line = lineOf(w, t.line);
  const g = line && legsFor(w, line.id);
  return g ? pointAt(g, t.dist, { x: 0, y: 0 }) : t.prev; // shunting: where it stopped
}

/** Put `t` at the stop of `line` nearest to `target`, facing the side with more stops ahead (a loop: along). */
function enter(w: World, t: Train, line: Line, target: Vec): void {
  const pos = new Map(w.stations.map((s) => [s.id, s.pos]));
  let k = 0;
  line.stops.forEach((id, i) => {
    if (dist2(pos.get(id)!, target) < dist2(pos.get(line.stops[k]!)!, target)) k = i;
  });
  const g = legsFor(w, line.id)!;
  Object.assign(t, { line: line.id, dist: g.stopAt[k]!, speed: 0, dwell: NEW_TRAIN_DWELL });
  delete t.rejoin;
  t.dir = line.loop || line.stops.length - 1 - k >= k ? 1 : -1;
  pointAt(g, t.dist, t.prev);
}

/** A new train at the stop nearest to station `near`. The locomotive must already be paid for. */
export function placeTrain(w: World, lineId: Id, near: Id): Train {
  const train: Train = {
    id: w.nextId++,
    line: lineId,
    dist: 0,
    dir: 1,
    speed: 0,
    dwell: 0,
    cars: 0,
    riders: [],
    prev: { x: 0, y: 0 },
  };
  enter(w, train, lineOf(w, lineId)!, w.stations.find((s) => s.id === near)!.pos);
  w.trains.push(train);
  return train;
}

export function addTrain(
  w: World,
  cmd: Extract<Command, { t: 'train.add' }>,
  _ev: SimEvent[],
): RejectReason | undefined {
  if (!canSpend(w, 'locos')) return 'noLoco';
  spend(w, 'locos');
  placeTrain(w, cmd.line, cmd.near);
  return undefined;
}

const trainOf = (w: World, id: Id): Train => w.trains.find((t) => t.id === id)!; // ids checked by applyCommand
type Cmd<T extends Command['t']> = Extract<Command, { t: T }>;

export function addCar(w: World, cmd: Cmd<'car.add'>): RejectReason | undefined {
  const t = trainOf(w, cmd.train);
  if (t.kind === 'bullet') return 'notAllowed'; // bullets take no carriages
  if (!spend(w, 'cars')) return 'noCar';
  t.cars++;
  return undefined;
}

/**
 * Standard or bullet (TRAIN-006). A bullet runs faster with a locomotive's seats and no carriages, and takes one
 * carriage to run: one of its own if it has any (the rest go back to the dock), else one from the dock. Turning
 * standard again hands that carriage back. The riders aboard must fit in a bullet's seats.
 */
export function setTrainKind(w: World, cmd: Cmd<'train.kind'>): RejectReason | undefined {
  const t = trainOf(w, cmd.train);
  if ((t.kind ?? 'standard') === cmd.kind) return 'notAllowed';
  if (cmd.kind === 'standard') {
    delete t.kind;
    refund(w, 'cars');
    return undefined;
  }
  if (t.riders.length > LOCO_CAPACITY) return 'tooFull';
  if (t.cars) refund(w, 'cars', t.cars - 1);
  else if (!spend(w, 'cars')) return 'noCar';
  t.cars = 0;
  t.kind = 'bullet';
  return undefined;
}

/** Detach a carriage, unless the riders aboard would no longer fit ("Train is too full to detach a carriage"). */
export function removeCar(w: World, cmd: Cmd<'car.remove'>): RejectReason | undefined {
  const t = trainOf(w, cmd.train);
  if (t.cars === 0) return 'notAllowed';
  if (t.riders.length > trainCapacity({ ...t, cars: t.cars - 1 })) return 'tooFull';
  t.cars--;
  refund(w, 'cars');
  return undefined;
}

/** Back to the depot at the next stop, once its riders are off. */
export function removeTrain(w: World, cmd: Cmd<'train.remove'>): RejectReason | undefined {
  trainOf(w, cmd.train).pending = { kind: 'remove' };
  return undefined;
}

/** Onto another line at the next stop, carriages and all, once its riders are off; it enters nearest `near`. */
export function moveTrain(w: World, cmd: Cmd<'train.move'>): RejectReason | undefined {
  const t = trainOf(w, cmd.train);
  if (cmd.line === (t.line ?? t.rejoin)) return 'notAllowed';
  t.pending = { kind: 'move', line: cmd.line, near: cmd.near };
  return undefined;
}

/** Seconds a train waits at a stop: a base, plus a little per rider getting on or off (half at an interchange). */
export const dwellFor = (moved: number, interchange: boolean): number =>
  DWELL_BASE + DWELL_PER_PASSENGER * moved * (interchange ? INTERCHANGE_DWELL_FACTOR : 1);

function stationOf(w: World, id: Id): Station | undefined {
  for (const s of w.stations) if (s.id === id) return s;
  return undefined;
}

/** Index of the stop a train standing at `d` is at (on a loop, `total` is stop 0), or -1 between stops. */
function stopAtDist(g: LineGeometry, d: number): number {
  const i = g.stopAt.indexOf(d);
  return i >= 0 || d !== totalOf(g) ? i : 0;
}

/**
 * Index of the next stop ahead, or -1 at the end of an open line. Expects `dist` normalised: on a loop
 * [0, total) going forward and (0, total] going back, so a stop always lies strictly ahead.
 */
function nextStop(line: Line, g: LineGeometry, t: Train): number {
  const n = g.stopAt.length;
  if (t.dir === 1) {
    for (let i = 0; i < n; i++) if (g.stopAt[i]! > t.dist) return i;
    return line.loop ? 0 : -1; // a loop's stop 0 again, at distance `total`
  }
  for (let i = n - 1; i >= 0; i--) if (g.stopAt[i]! < t.dist) return i;
  return -1;
}

/** Wrap or clamp `dist` into the range nextStop expects. */
function normalise(line: Line, g: LineGeometry, t: Train): void {
  const total = totalOf(g);
  if (line.loop) {
    if (t.dir === 1 && t.dist >= total) t.dist -= total;
    if (t.dir === -1 && t.dist <= 0) t.dist += total;
  } else t.dist = Math.min(Math.max(t.dist, 0), total);
}

/**
 * One tick of driving toward a point `remaining` ahead. Speed at the end of the tick: no faster than cruise, than
 * one tick of acceleration allows, or than still stops in time (on the braking curve v = √(2·a·remaining), one
 * tick of braking further down). It moves at its average speed over the tick, so travel times match the analytic
 * profile within a tick. Returns the distance covered, or -1 when it arrives this tick (speed is then 0).
 */
function drive(t: Train, remaining: number): number {
  const fast = t.kind === 'bullet';
  const a = fast ? BULLET_ACCEL : TRAIN_ACCEL;
  const v = Math.min(
    fast ? BULLET_CRUISE_SPEED : TRAIN_CRUISE_SPEED,
    t.speed + a * DT,
    Math.sqrt(2 * a * remaining) - a * DT,
  );
  const step = ((t.speed + v) / 2) * DT; // exact for constant acceleration
  t.speed = v > 0 && step < remaining ? v : 0;
  return t.speed > 0 ? step : -1;
}

/** Riders get off and on, then the train waits for them. */
function serve(w: World, t: Train, station: Station, ev: SimEvent[]): void {
  t.dwell = dwellFor(unloadAt(w, t, station, ev) + boardAt(w, t, station, ev), station.interchange);
}

/** Everyone off: riders for this symbol are delivered, the rest join the front of the queue. */
function alightAll(w: World, t: Train, station: Station, ev: SimEvent[]): number {
  const unloaded = unloadAt(w, t, station, ev);
  const rest = moveWhere(t.riders, station.waiting, () => true, Infinity, true);
  if (rest) ev.push({ tick: w.tick, e: 'alighted', train: t.id, station: station.id, n: rest });
  return unloaded + rest;
}

/**
 * A pending removal or move (TRAIN-005) happens here, everyone getting off first (at `station`, if any: a shunting
 * train has nobody aboard). 'retire': it leaves the world; 'moved': it is on its new line. Nothing happens, and
 * undefined comes back, if nothing is pending or the new line has since gone.
 */
function leaveHere(
  w: World,
  t: Train,
  station: Station | undefined,
  ev: SimEvent[],
): 'retire' | 'moved' | undefined {
  const p = t.pending;
  if (!p) return undefined;
  delete t.pending;
  const target = p.kind === 'move' ? lineOf(w, p.line) : undefined;
  if (p.kind === 'move' && !target) return undefined;
  if (station) alightAll(w, t, station, ev);
  if (p.kind === 'remove') return 'retire';
  enter(w, t, target!, stationOf(w, p.near)!.pos);
  return 'moved';
}

/** Back to the depot: the train leaves the world and its locomotive and carriages return to the inventory. */
function retire(w: World, i: number): void {
  const [t] = w.trains.splice(i, 1);
  refund(w, 'locos');
  refund(w, 'cars', carsHeld(t!));
}

/**
 * The movement system. Each train dwells, or drives to the next stop of its line (or the end of its detour), and
 * ends exactly on it: no stop is ever skipped. A train whose line lost its stop or was deleted lets everyone off
 * there, then shunts back onto its line or goes to the depot (tech spec §7.7). Driving on a line allocates nothing.
 */
export function advanceTrains(w: World, ev: SimEvent[]): void {
  for (let i = 0; i < w.trains.length; i++) {
    const t = w.trains[i]!;
    if (t.detour) {
      if (followDetour(w, t, ev) === 'retire') retire(w, i--);
      continue;
    }
    const line = lineOf(w, t.line);
    if (!line) {
      // Shunting (line null): wait out the shunt, then re-enter at the nearest stop, or retire if the line is gone.
      t.dwell = Math.max(0, t.dwell - DT);
      if (t.dwell > 0) continue;
      const left = leaveHere(w, t, undefined, ev);
      if (left === 'retire') retire(w, i--);
      if (left) continue;
      const home = lineOf(w, t.rejoin ?? null);
      if (home) enter(w, t, home, t.prev);
      else retire(w, i--);
      continue;
    }
    const g = legsFor(w, line.id)!;
    pointAt(g, t.dist, t.prev); // where it was before this tick, for render interpolation
    if (t.dwell > 0) {
      t.dwell = Math.max(0, t.dwell - DT);
      const k = t.dwell === 0 ? stopAtDist(g, t.dist) : -1;
      if (k >= 0) ev.push({ tick: w.tick, e: 'trainDeparted', train: t.id, station: line.stops[k]! });
      continue;
    }
    normalise(line, g, t);
    let k = nextStop(line, g, t);
    if (k < 0) {
      t.dir = t.dir === 1 ? -1 : 1; // at an open line's terminus, as a remap can leave it
      k = nextStop(line, g, t);
    }
    const target = t.dir === 1 && k === 0 ? totalOf(g) : g.stopAt[k]!;
    const step = drive(t, Math.abs(target - t.dist));
    lineStats(w, line.id).distance += step >= 0 ? step : Math.abs(target - t.dist);
    if (step >= 0) {
      t.dist += t.dir * step;
      continue;
    }
    t.dist = target;
    ev.push({ tick: w.tick, e: 'trainArrived', train: t.id, station: line.stops[k]! });
    // Turn round at a terminus now, not on departure: boarding asks where the train goes next.
    if (!line.loop && (k === 0 || k === line.stops.length - 1)) t.dir = k === 0 ? 1 : -1;
    const station = stationOf(w, line.stops[k]!)!;
    const left = leaveHere(w, t, station, ev);
    if (left === 'retire') retire(w, i--);
    else if (!left) serve(w, t, station, ev);
  }
}

/**
 * A train finishing along its old track after an edit. On arrival it resumes on its line if the line still stops
 * here; otherwise everyone gets off (riders for this symbol are delivered, the rest queue at the front) and it
 * shunts back onto its line, or retires if the line was deleted.
 */
function followDetour(w: World, t: Train, ev: SimEvent[]): 'retire' | undefined {
  const line = lineOf(w, t.line);
  const k = line ? line.stops.indexOf(t.to!) : -1;
  const d = t.detour!;
  if (line && k >= 0 && d.length >= 4) {
    // Aim the end at where the stop is drawn now: another edit may have shifted the corridor offsets since.
    const end = pointAt(legsFor(w, line.id)!, legsFor(w, line.id)!.stopAt[k]!, { x: 0, y: 0 });
    d[d.length - 2] = end.x;
    d[d.length - 1] = end.y;
  }
  const g = detourGeometry(d);
  pointAt(g, t.dist, t.prev);
  const step = drive(t, totalOf(g) - t.dist);
  if (step >= 0) {
    t.dist += step;
    return undefined;
  }
  const station = stationOf(w, t.to!)!;
  delete t.detour;
  delete t.to;
  ev.push({ tick: w.tick, e: 'trainArrived', train: t.id, station: station.id });
  const left = leaveHere(w, t, station, ev);
  if (left) return left === 'retire' ? 'retire' : undefined;
  if (line && k >= 0) {
    t.dist = legsFor(w, line.id)!.stopAt[k]!;
    if (!line.loop && (k === 0 || k === line.stops.length - 1)) t.dir = k === 0 ? 1 : -1;
    serve(w, t, station, ev);
    return undefined;
  }
  const moved = alightAll(w, t, station, ev);
  if (!line) return 'retire';
  Object.assign(t, {
    line: null,
    rejoin: line.id,
    dwell: SHUNT_SECONDS + dwellFor(moved, station.interchange),
  });
  return undefined;
}

// ── Line edits under running trains (TRAIN-004, tech spec §7.7) ──────────────────────────────────────────────

/** Where a train on a line is, in terms that survive an edit: a stop, or a fraction of a (from → to) segment. */
export type Anchor =
  { train: Train; at: Id; pos: Vec } | { train: Train; from: Id; to: Id; frac: number; rest: number[] };

/** Snapshot every train that is on a line, before a command may change the network. */
export function anchorTrains(w: World): Anchor[] {
  const out: Anchor[] = [];
  for (const t of w.trains) {
    const line = lineOf(w, t.line);
    if (!line || t.detour) continue; // shunting and detouring trains resolve themselves on arrival
    const g = legsFor(w, line.id)!;
    normalise(line, g, t);
    const here = stopAtDist(g, t.dist);
    if (here >= 0) {
      out.push({ train: t, at: line.stops[here]!, pos: pointAt(g, t.dist, { x: 0, y: 0 }) });
      continue;
    }
    const n = line.stops.length;
    const k = nextStop(line, g, t);
    const from = t.dir === 1 ? (k + n - 1) % n : (k + 1) % n;
    const total = totalOf(g);
    const to = t.dir === 1 && k === 0 ? total : g.stopAt[k]!;
    const start = t.dir === -1 && from === 0 ? total : g.stopAt[from]!;
    // The track still to cover: here, the drawn points strictly before the stop, then the stop.
    const p = pointAt(g, t.dist, { x: 0, y: 0 });
    const rest = [p.x, p.y];
    const m = g.cum.length;
    for (let j = t.dir === 1 ? 0 : m - 1; j >= 0 && j < m; j += t.dir) {
      const c = g.cum[j]!;
      if (t.dir === 1 ? c > t.dist && c < to : c < t.dist && c > to)
        rest.push(g.pts[2 * j]!, g.pts[2 * j + 1]!);
    }
    const q = pointAt(g, to, { x: 0, y: 0 });
    rest.push(q.x, q.y);
    out.push({
      train: t,
      from: line.stops[from]!,
      to: line.stops[k]!,
      frac: (t.dist - start) / (to - start),
      rest,
    });
  }
  return out;
}

/**
 * After the network changed: a train whose stop or segment is still on its line keeps its place (the same
 * fraction of the segment, if that is still about where it is); any other finishes along the old track it was on
 * (a detour, or a lone point if it was standing at a stop that is gone), and its arrival decides the rest.
 */
export function remapTrains(w: World, anchors: Anchor[]): void {
  for (const a of anchors) {
    const t = a.train;
    const line = lineOf(w, t.line);
    const g = line && legsFor(w, line.id);
    if ('at' in a) {
      const i = line ? line.stops.indexOf(a.at) : -1;
      if (i >= 0) t.dist = g!.stopAt[i]!;
      else Object.assign(t, { detour: [a.pos.x, a.pos.y], to: a.at, dist: 0, dwell: 0, speed: 0 });
      continue;
    }
    if (line && g) {
      const n = line.stops.length;
      const i = line.stops.indexOf(a.from);
      const j = line.stops.indexOf(a.to);
      const fwd = i >= 0 && j >= 0 && (j === i + 1 || (line.loop && i === n - 1 && j === 0));
      const back = i >= 0 && j >= 0 && (j === i - 1 || (line.loop && i === 0 && j === n - 1));
      if (fwd || back) {
        const total = totalOf(g);
        const start = back && i === 0 ? total : g.stopAt[i]!;
        const end = fwd && j === 0 ? total : g.stopAt[j]!;
        const dist = start + a.frac * (end - start);
        const p = pointAt(g, dist, { x: 0, y: 0 });
        // Same fraction, same place, unless the segment was redrawn with its bend the other way round: then that
        // place is elsewhere, and the old track is the way to go. A corridor shift just moves it with its line.
        if (Math.sqrt(dist2(p, { x: a.rest[0]!, y: a.rest[1]! })) <= CORRIDOR_OFFSET) {
          t.dist = dist;
          t.dir = fwd ? 1 : -1;
          continue;
        }
      }
    }
    Object.assign(t, { detour: a.rest, to: a.to, dist: 0 });
  }
}
