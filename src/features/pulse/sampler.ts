// What Metro Pulse measures (PULSE-001, product spec F1). Every 0.5 s of game time the sampler reads the world and
// keeps rolling averages over a 60 s window for the overlay layers (PULSE-002..005). It writes only to its own
// arrays, is never saved, and allocates nothing while sampling. A new world, a step back in time or a jump longer
// than the window (a replay seek) starts it again from what the world holds now.
import {
  PULSE_GRID,
  PULSE_HYSTERESIS,
  PULSE_SAMPLE_S,
  PULSE_UNDERUSED,
  PULSE_WINDOW_S,
  TICK_HZ,
} from '@/content/balance';
import { LINE_COUNT } from '@/render/theme';
import { trainCapacity } from '@/sim/boarding';
import { SYMBOLS } from '@/sim/city';
import { secondsToTicks } from '@/sim/clock';
import { bestAt } from '@/sim/routing';
import type { Id, Passenger, Symbol, World } from '@/sim/types';

const SAMPLE_TICKS = secondsToTicks(PULSE_SAMPLE_S);
const WINDOW_TICKS = secondsToTicks(PULSE_WINDOW_S);
export const NSYM = SYMBOLS.length;
const SYM = Object.fromEntries(SYMBOLS.map((s, i) => [s, i])) as Record<Symbol, number>;
export const TOP = 3;
/** Flow ribbons shown at most (PULSE-004). */
export const FLOWS = 5;

type Arr = Float32Array | Float64Array | Int32Array | Uint8Array;
function resized<A extends Arr>(a: A, size: number, fill = 0): A {
  const b = new (a.constructor as new (n: number) => A)(size);
  b.fill(fill);
  b.set(a as never);
  return b;
}

const held = new Int32Array(Math.max(TOP, FLOWS));
/**
 * Fills `out` with the ids of the highest scores above 0, best first, −1 for empty places. A place keeps its holder
 * until a challenger's score leads the holder's by PULSE_HYSTERESIS, so the numbered rings don't flicker.
 */
export function rank(out: Int32Array, ids: Int32Array, score: Float32Array, n: number): void {
  held.set(out);
  out.fill(-1);
  for (let r = 0; r < out.length; r++) {
    let best = -1;
    let holder = -1;
    for (let i = 0; i < n; i++) {
      const id = ids[i]!;
      if (id < 0 || !(score[i]! > 0) || out.includes(id)) continue;
      if (best < 0 || score[i]! > score[best]!) best = i;
      if (id === held[r]) holder = i;
    }
    if (best < 0) return;
    const keep = holder >= 0 && score[best]! <= score[holder]! * (1 + PULSE_HYSTERESIS);
    out[r] = ids[keep ? holder : best]!;
  }
}

/**
 * Read the arrays through the sampler each time: the per-station ones are replaced when the city outgrows them.
 * Per-station arrays are indexed like `world.stations`, and `stationIds` says which station each index measured.
 * Per-line arrays are indexed by `line.slot`, with −1 in `lineIds` for a free slot.
 */
export class PulseSampler {
  stationIds = new Int32Array(64).fill(-1);
  /** Passengers waiting. */
  waiting = new Float32Array(64);
  /** Mean seconds the waiting passengers have waited. */
  age = new Float32Array(64);
  /** The overcrowding timer, 0–1. */
  timer = new Float32Array(64);
  /** age × timer: only a station whose timer runs is stressed. */
  stress = new Float32Array(64);
  /** Passengers in transit, waiting or riding: origin station index × NSYM + the SYMBOLS index of their destination. */
  flow = new Float32Array(64 * NSYM);
  /** New passengers a minute, indexed like `flow`. */
  rate = new Float32Array(64 * NSYM);

  readonly lineIds = new Int32Array(LINE_COUNT).fill(-1);
  /** Riders ÷ capacity across the line's trains; 0 with no trains. */
  readonly load = new Float32Array(LINE_COUNT);
  /** Passengers boarding per minute. */
  readonly throughput = new Float32Array(LINE_COUNT);
  /** The line's share of all deliveries, 0–1. */
  readonly share = new Float32Array(LINE_COUNT);
  /** 1 once the load has stayed under PULSE_UNDERUSED.load for PULSE_UNDERUSED.seconds. */
  readonly underused = new Uint8Array(LINE_COUNT);

  /** Spawns per cell, decaying with the window: PULSE_GRID.w × PULSE_GRID.h, row-major over the city bounds. */
  readonly grid = new Float32Array(PULSE_GRID.w * PULSE_GRID.h);
  /** Station ids, most stressed first. */
  readonly stressed = new Int32Array(TOP).fill(-1);
  /** Line ids, highest load first. */
  readonly overloaded = new Int32Array(TOP).fill(-1);
  /** Flow keys (origin station id × NSYM + destination's SYMBOLS index) with a route, highest rate first. */
  readonly flows = new Int32Array(FLOWS).fill(-1);
  /** The rate of each of `flows`. */
  readonly flowRate = new Float32Array(FLOWS);
  /** Samples taken so far: a layer that caches what it drew from them redraws when this changes. */
  samples = 0;

  private world: Readonly<World> | null = null;
  private last = 0;
  private since = 0; // the sample before `last`: passengers born after it are new
  private count = 0; // stations measured last sample
  private spawned = new Float64Array(64); // each station's stats.spawned at the last sample
  private fresh = new Uint8Array(64);
  private flowNow = new Float32Array(64 * NSYM);
  private newNow = new Float32Array(64 * NSYM);
  private flowIds = new Int32Array(64 * NSYM);
  private flowScore = new Float32Array(64 * NSYM);
  private index = new Map<Id, number>(); // station id → index, rebuilt when the stations change
  private riders = new Float64Array(LINE_COUNT); // stats.lines counters at the last sample
  private delivered = new Float64Array(LINE_COUNT);
  private deliveryRate = new Float32Array(LINE_COUNT);
  private lowFor = new Float32Array(LINE_COUNT);
  private lineFresh = new Uint8Array(LINE_COUNT);
  private ridersNow = new Float32Array(LINE_COUNT);
  private capNow = new Float32Array(LINE_COUNT);

  /** Call once a frame. Samples when PULSE_SAMPLE_S of game time has passed; true if it did. */
  update(w: Readonly<World>): boolean {
    const gap = w.tick - this.last;
    if (w !== this.world || gap < 0 || gap > WINDOW_TICKS) {
      this.world = w;
      this.stressed.fill(-1);
      this.overloaded.fill(-1);
      this.flows.fill(-1);
      this.grid.fill(0);
      this.sample(w, true);
      return true;
    }
    if (gap < SAMPLE_TICKS) return false;
    this.sample(w, false);
    return true;
  }

  private sample(w: Readonly<World>, first: boolean): void {
    const dt = first ? 0 : (w.tick - this.last) / TICK_HZ;
    const a = first ? 1 : Math.min(1, dt / PULSE_WINDOW_S); // blend weight of this sample
    this.since = first ? w.tick : this.last;
    this.last = w.tick;
    this.samples++;
    this.sampleStations(w, first, a, dt);
    this.sampleLines(w, first, a, dt);
    rank(this.stressed, this.stationIds, this.stress, w.stations.length);
    rank(this.overloaded, this.lineIds, this.load, LINE_COUNT);
    this.rankFlows(w);
  }

  private sampleStations(w: Readonly<World>, first: boolean, a: number, dt: number): void {
    const n = w.stations.length;
    if (n > this.stationIds.length) this.grow(n);
    // ponytail: indexed like world.stations, so removing a station (Zen) restarts the averages of those after it
    let moved = first || n !== this.count;
    for (let i = 0; i < n; i++) {
      const id = w.stations[i]!.id;
      this.fresh[i] = first || this.stationIds[i] !== id ? 1 : 0;
      if (this.fresh[i]) moved = true;
      this.stationIds[i] = id;
    }
    this.stationIds.fill(-1, n);
    this.count = n;
    if (moved) {
      this.index.clear();
      for (let i = 0; i < n; i++) this.index.set(this.stationIds[i]!, i);
    }

    this.flowNow.fill(0, 0, n * NSYM);
    this.newNow.fill(0, 0, n * NSYM);
    for (const s of w.stations) for (const p of s.waiting) this.tally(p);
    for (const t of w.trains) for (const p of t.riders) this.tally(p);

    const perMin = dt > 0 ? 60 / dt : 0;
    const decay = 1 - a;
    for (let c = 0; c < this.grid.length; c++) this.grid[c]! *= decay;
    const { w: bw, h: bh } = w.city.bounds;
    for (let i = 0; i < n; i++) {
      const s = w.stations[i]!;
      const b = this.fresh[i] ? 1 : a;
      let ageSum = 0;
      for (const p of s.waiting) ageSum += w.tick - p.bornTick;
      const age = s.waiting.length ? ageSum / s.waiting.length / TICK_HZ : 0;
      this.waiting[i]! += (s.waiting.length - this.waiting[i]!) * b;
      this.age[i]! += (age - this.age[i]!) * b;
      this.timer[i]! += (s.crowd - this.timer[i]!) * b;
      this.stress[i] = this.age[i]! * this.timer[i]!;
      for (let k = i * NSYM; k < (i + 1) * NSYM; k++) {
        this.flow[k]! += (this.flowNow[k]! - this.flow[k]!) * b;
        // a new station starts from 0: one passenger in half a second is no rate
        this.rate[k] = this.fresh[i] ? 0 : this.rate[k]! + (this.newNow[k]! * perMin - this.rate[k]!) * a;
      }

      const spawned = w.stats.stations[s.id]?.spawned ?? 0;
      const k = this.fresh[i] ? 0 : spawned - this.spawned[i]!;
      this.spawned[i] = spawned;
      if (k > 0) {
        const cx = Math.min(PULSE_GRID.w - 1, Math.max(0, Math.floor((s.pos.x / bw) * PULSE_GRID.w)));
        const cy = Math.min(PULSE_GRID.h - 1, Math.max(0, Math.floor((s.pos.y / bh) * PULSE_GRID.h)));
        this.grid[cy * PULSE_GRID.w + cx]! += k;
      }
    }
  }

  private tally(p: Passenger): void {
    const o = this.index.get(p.origin);
    if (o === undefined) return;
    this.flowNow[o * NSYM + SYM[p.dest]]!++;
    if (p.bornTick > this.since) this.newNow[o * NSYM + SYM[p.dest]]!++;
  }

  /** Flows with no route can't be drawn along one, so they score 0. */
  private rankFlows(w: Readonly<World>): void {
    const n = this.count * NSYM;
    for (let k = 0; k < n; k++) {
      const id = this.stationIds[(k / NSYM) | 0]!;
      this.flowIds[k] = id * NSYM + (k % NSYM);
      const r = this.rate[k]!;
      this.flowScore[k] = r > 0 && bestAt(w as World, id, SYMBOLS[k % NSYM]!) < Infinity ? r : 0;
    }
    rank(this.flows, this.flowIds, this.flowScore, n);
    for (let r = 0; r < FLOWS; r++) {
      const key = this.flows[r]!;
      const i = key < 0 ? undefined : this.index.get((key / NSYM) | 0);
      this.flowRate[r] = i === undefined ? 0 : this.rate[i * NSYM + (key % NSYM)]!;
    }
  }

  private sampleLines(w: Readonly<World>, first: boolean, a: number, dt: number): void {
    const ids = this.lineIds;
    for (const l of w.lines) this.lineFresh[l.slot] = first || ids[l.slot] !== l.id ? 1 : 0;
    ids.fill(-1);
    for (const l of w.lines) ids[l.slot] = l.id;
    this.ridersNow.fill(0);
    this.capNow.fill(0);
    for (const t of w.trains) {
      const k = t.line === null ? -1 : ids.indexOf(t.line);
      if (k < 0) continue;
      this.ridersNow[k]! += t.riders.length;
      this.capNow[k]! += trainCapacity(t);
    }
    const perMin = dt > 0 ? 60 / dt : 0;
    let total = 0;
    for (const l of w.lines) {
      const k = l.slot;
      const fresh = this.lineFresh[k] === 1;
      const b = fresh ? 1 : a;
      const st = w.stats.lines[l.id];
      const riders = st?.riders ?? 0;
      const delivered = st?.deliveries ?? 0;
      const boardRate = fresh ? 0 : (riders - this.riders[k]!) * perMin;
      const deliveryRate = fresh ? 0 : (delivered - this.delivered[k]!) * perMin;
      this.riders[k] = riders;
      this.delivered[k] = delivered;
      const load = this.capNow[k] ? this.ridersNow[k]! / this.capNow[k]! : 0;
      this.load[k]! += (load - this.load[k]!) * b;
      this.throughput[k]! += (boardRate - this.throughput[k]!) * b;
      this.deliveryRate[k]! += (deliveryRate - this.deliveryRate[k]!) * b;
      total += this.deliveryRate[k]!;

      if (fresh) this.lowFor[k] = 0;
      if (this.load[k]! < PULSE_UNDERUSED.load) this.lowFor[k]! += dt;
      else if (this.load[k]! > PULSE_UNDERUSED.load * (1 + PULSE_HYSTERESIS)) this.lowFor[k] = 0;
      this.underused[k] = this.lowFor[k]! >= PULSE_UNDERUSED.seconds ? 1 : 0;
    }
    for (let k = 0; k < LINE_COUNT; k++) {
      if (ids[k]! < 0) {
        this.load[k] = this.throughput[k] = this.deliveryRate[k] = this.lowFor[k] = this.underused[k] = 0;
      }
      this.share[k] = total > 0 ? this.deliveryRate[k]! / total : 0;
    }
  }

  private grow(n: number): void {
    let size = this.stationIds.length;
    while (size < n) size *= 2;
    this.stationIds = resized(this.stationIds, size, -1);
    this.waiting = resized(this.waiting, size);
    this.age = resized(this.age, size);
    this.timer = resized(this.timer, size);
    this.stress = resized(this.stress, size);
    this.flow = resized(this.flow, size * NSYM);
    this.spawned = resized(this.spawned, size);
    this.fresh = resized(this.fresh, size);
    this.flowNow = resized(this.flowNow, size * NSYM);
    this.rate = resized(this.rate, size * NSYM);
    this.newNow = resized(this.newNow, size * NSYM);
    this.flowIds = resized(this.flowIds, size * NSYM);
    this.flowScore = resized(this.flowScore, size * NSYM);
  }
}
