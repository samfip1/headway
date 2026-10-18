import { describe, expect, test } from 'vitest';
import { DWELL_BASE, DWELL_PER_PASSENGER, TICK_HZ, TRAIN_ACCEL, TRAIN_CRUISE_SPEED } from '@/content/balance';
import { applyCommand } from './commands';
import { legsFor } from './line-geometry';
import { step } from './step';
import { makeWorld } from './testing';
import { dwellFor, trainPos } from './trains';
import type { SimEvent, World } from './types';

const rules = { upgrades: 'none' as const }; // no weekly pause
const row = (...xs: number[]) => xs.map((x): ['res', number, number] => ['res', x, 100]);
type Ev<K extends SimEvent['e']> = Extract<SimEvent, { e: K }>;

/** Step (at most a minute of game time) until an event of this kind; `watch` sees the world after every tick. */
function next<K extends SimEvent['e']>(w: World, kind: K, watch?: (w: World) => void): Ev<K> {
  for (let i = 0; i < 60 * TICK_HZ; i++) {
    const ev: SimEvent[] = [];
    step(w, [], ev);
    watch?.(w);
    for (const e of ev) if (e.e === kind) return e as Ev<K>;
  }
  throw new Error(`no ${kind} within a minute`);
}

/** Seconds to cover d from rest to rest: two ramps and a cruise, or a triangle profile if too short to cruise. */
function analytic(d: number): number {
  const v = TRAIN_CRUISE_SPEED;
  const a = TRAIN_ACCEL;
  return d >= (v * v) / a ? d / v + v / a : 2 * Math.sqrt(d / a);
}

describe('travel', () => {
  test.each([30, 60, 100, 300, 450])('%i units takes the analytic time, within one tick', (d) => {
    const w = makeWorld({ stations: row(100, 100 + d), lines: [[0, 1]], rules });
    const left = next(w, 'trainDeparted');
    const arrived = next(w, 'trainArrived');
    expect(Math.abs(arrived.tick - left.tick - analytic(d) * TICK_HZ)).toBeLessThanOrEqual(1);
  });

  test('the train stops exactly on the station, never overshoots, and never runs backwards', () => {
    const w = makeWorld({ stations: row(100, 400), lines: [[0, 1]], rules });
    const t = w.trains[0]!;
    const end = legsFor(w, t.line!)!.stopAt[1]!;
    let last = t.dist;
    next(w, 'trainArrived', () => {
      expect(t.dist).toBeGreaterThanOrEqual(last);
      expect(t.dist).toBeLessThanOrEqual(end);
      expect(t.speed).toBeLessThanOrEqual(TRAIN_CRUISE_SPEED);
      last = t.dist;
    });
    const p = trainPos(w, t);
    expect(Math.abs(p.x - 400)).toBeLessThan(1e-6);
    expect(Math.abs(p.y - 100)).toBeLessThan(1e-6);
  });

  test('a train at rest just short of a stop (as a line edit may leave it) arrives instead of stalling', () => {
    const w = makeWorld({ stations: row(100, 400), lines: [[0, 1]], rules });
    Object.assign(w.trains[0]!, { dist: 299.99, speed: 0, dwell: 0 });
    const ev: SimEvent[] = [];
    step(w, [], ev);
    expect(ev).toEqual([{ tick: w.tick, e: 'trainArrived', train: w.trains[0]!.id, station: 2 }]);
  });

  test('at a terminus the train has turned round by the arrival tick, ready for boarding', () => {
    const w = makeWorld({ stations: row(100, 400), lines: [[0, 1]], rules });
    const t = w.trains[0]!;
    expect(next(w, 'trainArrived')).toMatchObject({ train: t.id, station: 2 });
    expect(t.dir).toBe(-1);
  });

  test('a train on a deleted line goes back to the depot, returning its locomotive', () => {
    const w = makeWorld({ stations: row(100, 400), lines: [[0, 1]], rules });
    const locos = w.inv.locos;
    applyCommand(w, { t: 'line.delete', line: w.lines[0]!.id }, []);
    step(w, [], []);
    expect(w.trains).toEqual([]);
    expect(w.inv.locos).toBe(locos + 1);
  });
});

describe('dwell', () => {
  test('a base, plus a little per rider moved, half as much at an interchange', () => {
    expect(dwellFor(0, false)).toBe(DWELL_BASE);
    expect(dwellFor(4, false)).toBeCloseTo(DWELL_BASE + 4 * DWELL_PER_PASSENGER);
    expect(dwellFor(4, true)).toBeCloseTo(DWELL_BASE + 2 * DWELL_PER_PASSENGER);
    expect(dwellFor(10, false)).toBeGreaterThan(dwellFor(5, false));
  });

  test('the train departs from the station it arrived at, one dwell later', () => {
    const w = makeWorld({ stations: row(100, 400, 700), lines: [[0, 1, 2]], rules });
    const arrived = next(w, 'trainArrived');
    const left = next(w, 'trainDeparted');
    expect(left).toMatchObject({ train: arrived.train, station: arrived.station });
    expect(left.tick - arrived.tick).toBe(Math.ceil(DWELL_BASE * TICK_HZ));
  });

  test('a new train departs from its first stop, and a loop train from stop 0 after a full lap', () => {
    const w = makeWorld({
      stations: [
        ['res', 100, 100],
        ['res', 300, 100],
        ['res', 300, 300],
      ],
      lines: [[0, 1, 2]],
      rules,
    });
    applyCommand(w, { t: 'line.extend', line: 4, end: 'tail', stop: 1 }, []); // loop 1 → 2 → 3 → 1
    expect(next(w, 'trainDeparted').station).toBe(1);
    const stations = [next(w, 'trainArrived'), next(w, 'trainArrived'), next(w, 'trainArrived')].map(
      (e) => e.station,
    );
    expect(stations).toEqual([2, 3, 1]);
    expect(w.trains[0]!.dist).toBe(legsFor(w, 4)!.cum.at(-1)); // stop 0, reached going forward, sits at `total`
    expect(next(w, 'trainDeparted').station).toBe(1);
  });
});
