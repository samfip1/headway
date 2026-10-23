import { describe, expect, test } from 'vitest';
import { TICK_HZ } from '@/content/balance';
import { unloadAt } from './boarding';
import { SYMBOLS } from './city';
import { int, pick, seedStreams } from './rng';
import { makeWorld, run } from './testing';
import { dwellFor } from './trains';
import type { Passenger, SimEvent, Symbol, Train, World } from './types';

const rules = { upgrades: 'none' as const, gameOver: false };
let nextPax = 10_000;
const pax = (dest: Symbol, origin = 1): Passenger => ({ id: nextPax++, dest, origin, bornTick: 0 });
const at = (w: World, id: number) => w.stations.find((s) => s.id === id)!;
/** A world from a row of stations at y 100 (x 60, 120, …) and lines given as station indices. */
const row = (symbols: Symbol[], lines: number[][]) =>
  makeWorld({ rules, stations: symbols.map((s, i) => [s, 60 + i * 60, 100]), lines });
/** Train `t` stands at station `id` heading `dir` (as after any terminus turn), with these riders. */
function standing(t: Train, dir: 1 | -1, riders: Passenger[]): Train {
  return Object.assign(t, { dir, riders });
}

describe('unloadAt', () => {
  test('delivers riders for this symbol, with one event and the stats; others stay, in order', () => {
    const w = row(['res', 'off', 'ret'], [[0, 1, 2]]);
    const [p1, p2, p3, p4] = [pax('off'), pax('ret'), pax('off'), pax('ret')];
    const t = standing(w.trains[0]!, 1, [p1, p2, p3, p4]);
    const ev: SimEvent[] = [];
    expect(unloadAt(w, t, at(w, 2), ev)).toBe(2);
    expect(t.riders).toEqual([p2, p4]);
    expect(ev).toEqual([{ tick: 0, e: 'delivered', station: 2, n: 2, line: t.line }]);
    expect(w.stats.delivered).toBe(2);
    expect(w.stats.stations[2]!.delivered).toBe(2);
    expect(w.stats.lines[t.line!]!.deliveries).toBe(2);
    expect(unloadAt(w, t, at(w, 2), ev)).toBe(0); // nothing left for here: no empty event
    expect(ev).toHaveLength(1);
  });

  // a: 1 res – 2 off – 3 res     b: 3 res – 4 ret      (3 is where the lines meet)
  test('a rider changes line where that is strictly cheaper, and joins the front of the queue', () => {
    const w = row(
      ['res', 'off', 'res', 'ret'],
      [
        [0, 1, 2],
        [2, 3],
      ],
    );
    const t = w.trains.find((x) => x.line === w.lines[0]!.id)!;
    const [toRet, toOff] = [pax('ret'), pax('off')];
    standing(t, -1, [toRet, toOff]); // at a's terminus 3, turned round
    const queued = pax('off', 3);
    at(w, 3).waiting.push(queued);
    const ev: SimEvent[] = [];
    expect(unloadAt(w, t, at(w, 3), ev)).toBe(1);
    expect(t.riders).toEqual([toOff]); // riding back to 2 is still the best for this one
    expect(at(w, 3).waiting).toEqual([toRet, queued]);
    expect(ev).toEqual([{ tick: 0, e: 'alighted', train: t.id, station: 3, n: 1 }]); // for the renderer (CANVAS-008)
    expect(w.stats.transfers).toBe(1);
    expect(w.stats.delivered).toBe(0);
  });

  test('only strictly: a tie between riding on and changing stays aboard', () => {
    // a: 1 res – 2 … – ret at the end; b: 1 res – ret, one stop. Changing costs PENALTY + 1 = 4.
    for (const [ride, leaves] of [
      [4, false],
      [5, true],
    ] as const) {
      const symbols: Symbol[] = ['res', ...Array<Symbol>(ride - 1).fill('off'), 'ret', 'ret'];
      const w = row(symbols, [Array.from({ length: ride + 1 }, (_, i) => i), [0, ride + 1]]);
      const t = standing(w.trains[0]!, 1, [pax('ret')]);
      expect(unloadAt(w, t, at(w, 1), [])).toBe(leaves ? 1 : 0);
    }
  });

  test('turning back on the same line is not a change: a rider heading the long way round stays (D-35)', () => {
    const w = row(['ret', ...Array<Symbol>(8).fill('off'), 'res'], [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]]);
    const t = standing(w.trains[0]!, 1, [pax('ret')]); // at station 3, heading away from ret at station 1
    expect(unloadAt(w, t, at(w, 3), [])).toBe(0);
  });

  test('riders with no route anywhere stay aboard', () => {
    const w = row(
      ['res', 'off', 'res', 'ret', 'uni'],
      [
        [0, 1, 2],
        [3, 4],
      ],
    ); // two separate lines
    const t = standing(w.trains[0]!, 1, [pax('ret'), pax('air'), pax('uni')]);
    expect(unloadAt(w, t, at(w, 2), [])).toBe(0);
    expect(t.riders).toHaveLength(3);
  });
});

test('in the running sim: the train delivers on arrival and dwells for what it moved', () => {
  const w = row(['res', 'off', 'ret'], [[0, 1, 2]]);
  const t = w.trains[0]!;
  t.riders.push(pax('off'), pax('off'), pax('ret'));
  const ev: SimEvent[] = [];
  for (let i = 0; i < 30 * TICK_HZ && !ev.some((e) => e.e === 'delivered'); i++) ev.push(...run(w, 1));
  expect(ev.filter((e) => e.e === 'delivered')).toEqual([expect.objectContaining({ station: 2, n: 2 })]);
  expect(t.dwell).toBeCloseTo(dwellFor(2, false));
  expect(t.riders.map((p) => p.dest)).toEqual(['ret']);
});

// ROUTE-002 acceptance: nobody is ever delivered to the wrong symbol, and the score counts every delivery.
test('property: 20 random networks × 3 000 ticks deliver every leaver to their own symbol', () => {
  const r = seedStreams(12).map;
  let delivered = 0;
  let changed = 0;
  for (let n = 0; n < 20; n++) {
    const w = makeWorld({
      rules,
      stations: Array.from({ length: 8 }, () => [
        pick(r, SYMBOLS.slice(0, 5)),
        int(r, 40, 520),
        int(r, 40, 560),
      ]),
      lines: [
        [0, 1, 2, 3],
        [3, 4, 5],
        [5, 6, 7, 1],
      ],
    });
    for (const t of w.trains) for (let k = 0; k < 6; k++) t.riders.push(pax(pick(r, SYMBOLS), 0));
    let seen = 0;
    for (let tick = 0; tick < 3000; tick++) {
      const before = new Map(w.trains.map((t) => [t.id, [...t.riders]]));
      const arrived = new Map(
        run(w, 1).flatMap((e) => (e.e === 'trainArrived' ? [[e.train, e.station]] : [])),
      );
      for (const t of w.trains)
        for (const p of before.get(t.id)!.filter((p) => !t.riders.includes(p))) {
          const station = at(w, arrived.get(t.id)!); // riders only ever leave at a stop
          if (station.waiting.includes(p)) changed++;
          else {
            expect(p.dest).toBe(station.symbol);
            seen++;
          }
        }
    }
    expect(w.stats.delivered).toBe(seen);
    delivered += seen;
  }
  expect(delivered).toBeGreaterThan(80);
  expect(changed).toBeGreaterThan(5);
});
