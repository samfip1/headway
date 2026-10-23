// Passenger routing (ROUTE-001, tech spec §7.5). A state (station, line, dir) is "aboard, or about to board, a
// train on `line` at `station` heading `dir`". For each symbol, a backwards multi-source Dijkstra gives every
// state its cost to reach a station of that symbol: 1 per stop ridden, TRANSFER_PENALTY per change of line.
// The table is cached per world until netVersion changes (station spawns and line edits both bump it) or the
// directions trains run in on a loop do.
import { TRANSFER_PENALTY } from '@/content/balance';
import { SYMBOLS } from './city';
import { MinHeap } from './heap';
import type { Id, Line, Symbol, World } from './types';

export interface Routing {
  stationIdx: ReadonlyMap<Id, number>;
  lineIdx: ReadonlyMap<Id, number>;
  /** States per station: 2 × lines. State = stationIdx × perStation + lineIdx × 2 + dirBit (0 = +1, 1 = −1). */
  perStation: number;
  /**
   * Where riding on takes a state: the state at the next stop, after turning at a terminus (the turn is free:
   * same train, same line). −1 marks a state that does not exist (the line does not serve the station).
   */
  next: Int32Array;
  /** cost[symbolIdx × states + state]; Infinity when unreachable. Symbols index SYMBOLS. */
  cost: Float64Array;
}

const cache = new WeakMap<World, { version: number; loops: number; routing: Routing }>();
const heap = new MinHeap(); // shared scratch: the sim is single-threaded and build() never re-enters

/**
 * The directions trains run in on a loop, as bits (1 = +1, 2 = −1); 0 when none run on it. Loop trains never turn,
 * so a direction no train runs in is no way to travel, and planning on it strands passengers (TEST-002, D-80).
 * Open lines are always both ways: their trains turn at the ends.
 */
function loopDirs(w: World, line: Line): number {
  let m = 0;
  if (line.loop) for (const t of w.trains) if (t.line === line.id) m |= t.dir === 1 ? 1 : 2;
  return m;
}

/** loopDirs of every line, packed: a train added, moved or removed on a loop changes the table without an edit. */
function loopsKey(w: World): number {
  let key = 0;
  for (const l of w.lines) key = key * 4 + loopDirs(w, l);
  return key;
}

export function routingFor(w: World): Routing {
  const hit = cache.get(w);
  const loops = loopsKey(w);
  if (hit && hit.version === w.netVersion && hit.loops === loops) return hit.routing;
  const routing = build(w);
  cache.set(w, { version: w.netVersion, loops, routing });
  return routing;
}

const dirBit = (dir: 1 | -1) => (dir === 1 ? 0 : 1);

function build(w: World): Routing {
  const stationIdx = new Map(w.stations.map((s, i) => [s.id, i]));
  const lineIdx = new Map(w.lines.map((l, i) => [l.id, i]));
  const perStation = 2 * w.lines.length;
  const states = w.stations.length * perStation;
  const next = new Int32Array(states).fill(-1);
  w.lines.forEach((line, li) => {
    const at = line.stops.map((id) => stationIdx.get(id)! * perStation + li * 2);
    const n = at.length;
    for (let j = 0; j < n; j++) {
      const ahead = j + 1 < n ? j + 1 : line.loop ? 0 : -1; // -1: the terminus, so turn and go back
      const behind = j > 0 ? j - 1 : line.loop ? n - 1 : -1;
      next[at[j]!] = ahead >= 0 ? at[ahead]! : at[j - 1]! + 1;
      next[at[j]! + 1] = behind >= 0 ? at[behind]! + 1 : at[1]!;
    }
    // A loop with trains on it only one way: the other direction's states do not exist. A loop's directions never
    // lead into each other, so nothing else points at them.
    const dirs = loopDirs(w, line);
    if (dirs)
      for (const s of at) {
        if (!(dirs & 1)) next[s] = -1;
        if (!(dirs & 2)) next[s + 1] = -1;
      }
  });

  // Ride edges reversed, as compressed lists: prev[prevStart[s] … prevStart[s+1]) are the states riding into s.
  const prevStart = new Int32Array(states + 1);
  for (let s = 0; s < states; s++) if (next[s]! >= 0) prevStart[next[s]! + 1]!++;
  for (let s = 0; s < states; s++) prevStart[s + 1]! += prevStart[s]!;
  const prev = new Int32Array(prevStart[states]!);
  const fill = prevStart.slice(0, states);
  for (let s = 0; s < states; s++) if (next[s]! >= 0) prev[fill[next[s]!]!++] = s;

  const cost = new Float64Array(SYMBOLS.length * states).fill(Infinity);
  SYMBOLS.forEach((sym, k) => {
    const base = k * states;
    heap.clear();
    w.stations.forEach((st, i) => {
      if (st.symbol !== sym) return;
      for (let s = i * perStation; s < (i + 1) * perStation; s++)
        if (next[s]! >= 0) {
          cost[base + s] = 0;
          heap.push(0, s);
        }
    });
    while (heap.size) {
      const s = heap.pop();
      const c = heap.lastKey;
      if (c > cost[base + s]!) continue; // stale entry
      for (let e = prevStart[s]!; e < prevStart[s + 1]!; e++) {
        const p = prev[e]!;
        if (c + 1 < cost[base + p]!) {
          cost[base + p] = c + 1;
          heap.push(c + 1, p);
        }
      }
      // Transfers are symmetric: any state of another line at this station reaches s at the penalty.
      const first = s - (s % perStation);
      const line = (s % perStation) >> 1;
      for (let p = first; p < first + perStation; p++) {
        if (next[p]! < 0 || (p - first) >> 1 === line) continue;
        if (c + TRANSFER_PENALTY < cost[base + p]!) {
          cost[base + p] = c + TRANSFER_PENALTY;
          heap.push(c + TRANSFER_PENALTY, p);
        }
      }
    }
  });
  return { stationIdx, lineIdx, perStation, next, cost };
}

/** The table index of a state, or −1 if the station or line is unknown or the line does not serve the station. */
export function stateOf(r: Routing, station: Id, line: Id, dir: 1 | -1): number {
  const i = r.stationIdx.get(station);
  const l = r.lineIdx.get(line);
  if (i === undefined || l === undefined) return -1;
  const s = i * r.perStation + l * 2 + dirBit(dir);
  return r.next[s]! >= 0 ? s : -1;
}

const costAt = (r: Routing, s: number, symbol: Symbol) =>
  s < 0 ? Infinity : r.cost[SYMBOLS.indexOf(symbol) * r.next.length + s]!;

/** Cost to reach `symbol` from aboard (or boarding) `line` heading `dir` at `station`. */
export const costOf = (w: World, station: Id, line: Id, dir: 1 | -1, symbol: Symbol): number => {
  const r = routingFor(w);
  return costAt(r, stateOf(r, station, line, dir), symbol);
};

/** Cheapest cost to reach `symbol` from `station`: 0 at a station of that symbol, Infinity if unreachable. */
export function bestAt(w: World, station: Id, symbol: Symbol): number {
  const r = routingFor(w);
  const i = r.stationIdx.get(station);
  if (i === undefined) return Infinity;
  if (w.stations[i]!.symbol === symbol) return 0;
  let best = Infinity;
  for (let s = i * r.perStation; s < (i + 1) * r.perStation; s++)
    if (r.next[s]! >= 0) best = Math.min(best, costAt(r, s, symbol));
  return best;
}

/** The board rule: this train is on a cheapest route to `symbol` from here (a route exists, and it is not here). */
export function isOptimal(w: World, station: Id, line: Id, dir: 1 | -1, symbol: Symbol): boolean {
  const c = costOf(w, station, line, dir, symbol);
  return c > 0 && c < Infinity && c <= bestAt(w, station, symbol); // 0: already there, nothing to ride
}

/**
 * The alight rule (tech spec §7.5): changing line here is strictly cheaper than riding on. Riders with no route
 * either way stay aboard, since riding on may reconnect them.
 */
export function changeIsBetter(w: World, station: Id, line: Id, dir: 1 | -1, symbol: Symbol): boolean {
  const r = routingFor(w);
  const s = stateOf(r, station, line, dir);
  if (s < 0) return false;
  const base = SYMBOLS.indexOf(symbol) * r.next.length;
  const first = s - (s % r.perStation);
  let change = Infinity;
  for (let p = first; p < first + r.perStation; p++)
    if (r.next[p]! >= 0 && p >> 1 !== s >> 1) change = Math.min(change, r.cost[base + p]!); // other lines only
  return change + TRANSFER_PENALTY < 1 + r.cost[base + r.next[s]!]!;
}
