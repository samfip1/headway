import { describe, expect, test } from 'vitest';
import { LOCO_CAPACITY, PULSE_SAMPLE_S, PULSE_UNDERUSED, PULSE_WINDOW_S, TICK_HZ } from '@/content/balance';
import { SYMBOLS } from '@/sim/city';
import { NEVER } from '@/sim/clock';
import { demandEvery, makeWorld, run } from '@/sim/testing';
import type { Passenger, Symbol, World } from '@/sim/types';
import { NSYM, PulseSampler, rank } from './sampler';

const SAMPLE = PULSE_SAMPLE_S * TICK_HZ;
/** Run the world `seconds` of game time, sampling every 0.5 s as the game would. */
function sampled(w: World, p: PulseSampler, seconds: number): void {
  for (let s = 0; s < seconds; s += PULSE_SAMPLE_S) {
    run(w, SAMPLE);
    p.update(w);
  }
}
const pax = (w: World, origin: number, dest: Symbol, n: number): Passenger[] =>
  Array.from({ length: n }, () => ({ id: w.nextId++, dest, origin, bornTick: w.tick }));

describe('lines', () => {
  // Two lines with a train each. Line A's train is full of riders bound for a hospital no line reaches, so they
  // never get off; line B carries nobody.
  const twoLines = () => {
    const w = makeWorld({
      stations: [
        ['res', 100, 100],
        ['off', 300, 100],
        ['res', 100, 400],
        ['off', 300, 400],
      ],
      lines: [
        [0, 1],
        [2, 3],
      ],
    });
    const [a, b] = w.lines;
    w.trains.find((t) => t.line === a!.id)!.riders = pax(w, w.stations[0]!.id, 'hos', LOCO_CAPACITY);
    return { w, a: a!, b: b! };
  };

  test('a saturated line ranks first and an idle one is flagged underused after 60 s', () => {
    const { w, a, b } = twoLines();
    const p = new PulseSampler();
    p.update(w);
    sampled(w, p, PULSE_UNDERUSED.seconds - 5);
    expect(p.underused[b.slot]).toBe(0); // not yet
    sampled(w, p, 10);
    expect(p.overloaded[0]).toBe(a.id);
    expect([...p.overloaded].slice(1)).toEqual([-1, -1]); // an empty line isn't ranked at all
    expect(p.load[a.slot]).toBeCloseTo(1);
    expect(p.load[b.slot]).toBe(0);
    expect(p.underused[a.slot]).toBe(0);
    expect(p.underused[b.slot]).toBe(1);
    expect(p.lineIds[a.slot]).toBe(a.id);
    expect(p.lineIds[6]).toBe(-1);
  });

  test('a deleted line leaves its slot empty', () => {
    const { w, b } = twoLines();
    const p = new PulseSampler();
    sampled(w, p, 70);
    w.lines = w.lines.filter((l) => l !== b);
    sampled(w, p, 1);
    expect([p.lineIds[b.slot], p.load[b.slot], p.underused[b.slot]]).toEqual([-1, 0, 0]);
  });
});

describe('stations', () => {
  test('the station waiting longest under a running timer is most stressed; one not crowded never ranks', () => {
    const w = makeWorld({
      rules: { gameOver: false },
      stations: [
        ['res', 100, 100],
        ['res', 300, 300],
        ['off', 500, 100],
      ],
    });
    const [x, y, z] = w.stations;
    x!.waiting = pax(w, x!.id, 'off', 10);
    run(w, 10 * TICK_HZ);
    y!.waiting = pax(w, y!.id, 'off', 10); // as crowded, but 10 s younger
    z!.waiting = pax(w, z!.id, 'res', 3);
    const p = new PulseSampler();
    sampled(w, p, 30);
    expect([...p.stressed]).toEqual([x!.id, y!.id, -1]);
    expect(p.waiting[0]).toBeCloseTo(10);
    expect(p.age[2]).toBeGreaterThan(0);
    expect(p.stress[2]).toBe(0);
  });

  test('the flow matrix counts passengers waiting and riding by origin and destination', () => {
    const w = makeWorld({
      stations: [
        ['res', 100, 100],
        ['off', 300, 100],
      ],
      lines: [[0, 1]],
    });
    const [r, o] = w.stations;
    r!.waiting = [...pax(w, r!.id, 'off', 2), ...pax(w, r!.id, 'hos', 1)];
    w.trains[0]!.riders = pax(w, r!.id, 'off', 1);
    o!.waiting = pax(w, o!.id, 'res', 4);
    const p = new PulseSampler();
    p.update(w);
    const at = (i: number, dest: Symbol) => p.flow[i * SYMBOLS.length + SYMBOLS.indexOf(dest)];
    expect([at(0, 'off'), at(0, 'hos'), at(1, 'res'), at(1, 'off')]).toEqual([3, 1, 4, 0]);
  });
});

test('the density grid holds every spawn, decayed by the window', () => {
  const w = makeWorld({
    rules: demandEvery(1),
    spawn: true,
    stations: [
      ['res', 100, 100],
      ['off', 700, 500],
    ],
  });
  w.nextStationTick = NEVER; // a station appearing mid-test would be first seen, not counted
  const p = new PulseSampler();
  p.update(w);
  const decay = 1 - PULSE_SAMPLE_S / PULSE_WINDOW_S;
  let expected = 0;
  for (let i = 0; i < 40; i++) {
    const before = w.stats.spawned;
    run(w, SAMPLE);
    p.update(w);
    expected = expected * decay + (w.stats.spawned - before);
  }
  expect(expected).toBeGreaterThan(10);
  expect(p.grid.reduce((a, b) => a + b, 0)).toBeCloseTo(expected, 3);
  // each spawn sits in its station's cell: (100, 100) of 1000 × 600 is column 6, row 6 of 64 × 40
  expect(p.grid[6 * 64 + 6]).toBeGreaterThan(0);
});

test('flows rank by new passengers a minute, and only those with a route', () => {
  const w = makeWorld({
    rules: { gameOver: false },
    stations: [
      ['res', 100, 100],
      ['off', 300, 100],
      ['ret', 500, 100],
      ['hos', 100, 400], // on no line
    ],
    lines: [[0, 1, 2]],
  });
  const [r, , , h] = w.stations;
  const key = (id: number, dest: Symbol) => id * NSYM + SYMBOLS.indexOf(dest);
  const p = new PulseSampler();
  p.update(w);
  const a = PULSE_SAMPLE_S / PULSE_WINDOW_S;
  let expected = 0;
  for (let i = 0; i < 240; i++) {
    run(w, SAMPLE);
    r!.waiting.push(...pax(w, r!.id, 'off', 2), ...pax(w, r!.id, 'ret', 1), ...pax(w, r!.id, 'hos', 5));
    h!.waiting.push(...pax(w, h!.id, 'res', 5));
    p.update(w);
    expected += (2 * (60 / PULSE_SAMPLE_S) - expected) * a;
  }
  expect([...p.flows]).toEqual([key(r!.id, 'off'), key(r!.id, 'ret'), -1, -1, -1]);
  expect(p.flowRate[0]).toBeCloseTo(expected, 1);
  expect(p.flowRate[1]).toBeCloseTo(expected / 2, 1);
  expect(p.rate[SYMBOLS.indexOf('hos')]).toBeGreaterThan(p.flowRate[0]!); // busiest, but nowhere to go
});

describe('rank', () => {
  test('a place changes hands only when the challenger leads by 10 %', () => {
    const ids = new Int32Array([10, 20, 30, 40, -1]);
    const score = new Float32Array([5, 4, 3, 0, 9]);
    const out = new Int32Array(3).fill(-1);
    rank(out, ids, score, 5);
    expect([...out]).toEqual([10, 20, 30]); // 40 scores 0, and index 4 is an empty slot
    score[1] = 5.4;
    rank(out, ids, score, 5);
    expect([...out]).toEqual([10, 20, 30]);
    score[1] = 5.6;
    rank(out, ids, score, 5);
    expect([...out]).toEqual([20, 10, 30]);
    score[3] = 3.2;
    rank(out, ids, score, 5);
    expect([...out]).toEqual([20, 10, 30]);
    score[3] = 3.4;
    rank(out, ids, score, 5);
    expect([...out]).toEqual([20, 10, 40]);
    score.fill(0);
    score[2] = 1;
    rank(out, ids, score, 5);
    expect([...out]).toEqual([30, -1, -1]);
  });
});

test('a new world, a step back or a jump past the window starts again', () => {
  const w = makeWorld({ stations: [['res', 100, 100]] });
  const p = new PulseSampler();
  expect(p.update(w)).toBe(true);
  expect(p.update(w)).toBe(false); // not 0.5 s yet
  run(w, SAMPLE);
  expect(p.update(w)).toBe(true);
  w.stations[0]!.waiting = pax(w, w.stations[0]!.id, 'off', 4);
  w.tick += PULSE_WINDOW_S * TICK_HZ + 1; // a replay seek forward: the 4 are the whole average, not 1/120 of them
  p.update(w);
  expect(p.waiting[0]).toBe(4);
  const other = makeWorld({
    stations: [
      ['off', 1, 1],
      ['res', 2, 2],
    ],
  });
  p.update(other);
  expect([...p.stationIds].slice(0, 3)).toEqual([other.stations[0]!.id, other.stations[1]!.id, -1]);
  expect(p.waiting[0]).toBe(0);
});

test('a city past 64 stations grows the arrays and keeps the averages', () => {
  const w = makeWorld({ stations: [['res', 100, 100]] });
  w.stations[0]!.waiting = pax(w, w.stations[0]!.id, 'off', 3);
  const p = new PulseSampler();
  p.update(w);
  for (let i = 0; i < 70; i++)
    w.stations.push({ ...w.stations[0]!, id: w.nextId++, waiting: [], pos: { x: 10 * i, y: 50 } });
  run(w, SAMPLE);
  p.update(w);
  expect(p.stationIds.length).toBe(128);
  expect(p.stationIds[70]).toBe(w.stations[70]!.id);
  expect(p.waiting[0]).toBeCloseTo(3);
});
