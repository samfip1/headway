import { describe, expect, test } from 'vitest';
import { TICK_HZ } from '@/content/balance';
import { boardAt, trainCapacity } from './boarding';
import { NEVER } from './clock';
import { int, pick, seedStreams } from './rng';
import { isOptimal } from './routing';
import { demandEvery, makeWorld, run } from './testing';
import type { Passenger, SimEvent, Symbol, Train, World } from './types';

const rules = { upgrades: 'none' as const, gameOver: false };
let nextPax = 20_000;
const pax = (dest: Symbol): Passenger => ({ id: nextPax++, dest, origin: 2, bornTick: 0 });
const at = (w: World, id: number) => w.stations.find((s) => s.id === id)!;
// 1 res – 2 off – 3 ret, one line and its train; station 4 (uni) is on no line.
const world = () =>
  makeWorld({
    rules,
    stations: [
      ['res', 100, 100],
      ['off', 200, 100],
      ['ret', 300, 100],
      ['uni', 300, 300],
    ],
    lines: [[0, 1, 2]],
  });

describe('boardAt', () => {
  test('only passengers this train takes closer board, first in first out; the rest keep their order', () => {
    const w = world();
    const t = Object.assign(w.trains[0]!, { dir: 1 as 1 | -1 }); // at 2, heading for 3
    const q = [pax('res'), pax('ret'), pax('uni'), pax('ret'), pax('air'), pax('res')];
    at(w, 2).waiting.push(...q);
    const ev: SimEvent[] = [];
    expect(boardAt(w, t, at(w, 2), ev)).toBe(2);
    expect(t.riders).toEqual([q[1], q[3]]);
    expect(ev).toEqual([{ tick: 0, e: 'boarded', train: t.id, station: 2, n: 2 }]); // for the renderer (CANVAS-008)
    expect(at(w, 2).waiting).toEqual([q[0], q[2], q[4], q[5]]); // no route (uni, air) never boards
    expect(w.stats.lines[t.line!]!.riders).toBe(2);
    t.dir = -1;
    expect(boardAt(w, t, at(w, 2), [])).toBe(2);
    expect(t.riders.slice(2)).toEqual([q[0], q[5]]);
  });

  test('a full train leaves the rest; each carriage adds its seats', () => {
    for (const cars of [0, 1, 2]) {
      const w = world();
      const t = Object.assign(w.trains[0]!, { dir: 1 as const, cars });
      t.riders.push(pax('ret'));
      const q = Array.from({ length: 25 }, () => pax('ret'));
      at(w, 2).waiting.push(...q);
      expect(boardAt(w, t, at(w, 2), [])).toBe(trainCapacity(t) - 1);
      expect(t.riders).toHaveLength(trainCapacity(t));
      expect(at(w, 2).waiting).toEqual(q.slice(trainCapacity(t) - 1));
      expect(boardAt(w, t, at(w, 2), [])).toBe(0);
    }
  });

  test('at a terminus, passengers board for the way the train leaves', () => {
    const w = world();
    const t = w.trains[0]!; // starts at 1, heading for 3
    const back = [pax('res'), pax('off')];
    const onward = pax('ret'); // waiting at the terminus for a train that will never go further
    at(w, 3).waiting.push(...back, onward);
    const ev: SimEvent[] = [];
    for (let i = 0; i < 30 * TICK_HZ && !ev.some((e) => e.e === 'trainArrived' && e.station === 3); i++)
      ev.push(...run(w, 1));
    expect(t.dir).toBe(-1);
    expect(t.riders).toEqual(back);
    expect(at(w, 3).waiting).toEqual([onward]); // ret is here: never a passenger, but still never boards
  });
});

// ROUTE-003 acceptance: no train ever goes over capacity, and boarding is exactly what the routing table says.
test('property: 10 random networks × 6 000 ticks with spawning board by the table and never overfill', () => {
  const r = seedStreams(19).map;
  let boarded = 0;
  let leftFull = 0;
  for (let n = 0; n < 10; n++) {
    const w = makeWorld({
      rules: { ...rules, ...demandEvery(8) },
      spawn: true,
      city: { ...makeWorld().city, start: { lines: 3, locos: 3, cars: 0, crossings: 9, interchanges: 0 } },
      stations: Array.from({ length: 8 }, () => [
        pick<Symbol>(r, ['res', 'off', 'ret', 'uni']),
        int(r, 40, 520),
        int(r, 40, 560),
      ]),
      lines: [
        [0, 1, 2, 3],
        [3, 4, 5],
        [5, 6, 7, 1],
      ],
    });
    w.nextStationTick = NEVER; // keep the network still: the table is the same before and after each tick
    if (n % 2) w.trains[0]!.cars = 1;
    for (let tick = 0; tick < 6000; tick++) {
      const queues = new Map(w.stations.map((s) => [s.id, [...s.waiting]]));
      const ev = run(w, 1);
      const arrivals = new Map<number, Train[]>(); // two trains can reach one stop in the same tick
      for (const e of ev)
        if (e.e === 'trainArrived')
          arrivals.set(e.station, [
            ...(arrivals.get(e.station) ?? []),
            w.trains.find((x) => x.id === e.train)!,
          ]);
      for (const [station, trains] of arrivals)
        for (const p of queues.get(station)!) {
          const on = trains.find((t) => t.riders.includes(p));
          if (on) {
            expect(isOptimal(w, station, on.line!, on.dir, p.dest)).toBe(true);
            boarded++;
            continue;
          }
          expect(at(w, station).waiting).toContain(p);
          for (const t of trains)
            if (isOptimal(w, station, t.line!, t.dir, p.dest)) {
              expect(t.riders).toHaveLength(trainCapacity(t)); // left behind only by a full train
              leftFull++;
            }
        }
      for (const t of w.trains) expect(t.riders.length).toBeLessThanOrEqual(trainCapacity(t));
    }
  }
  expect(boarded).toBeGreaterThan(300);
  expect(leftFull).toBeGreaterThan(0);
});
