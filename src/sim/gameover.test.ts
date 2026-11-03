import { describe, expect, test } from 'vitest';
import { CROWD_FILL_SECONDS, STATION_CAPACITY, TICK_HZ } from '@/content/balance';
import { TICKS_PER_WEEK } from './clock';
import { checkGameOver } from './progression';
import { step } from './step';
import { makeWorld, run } from './testing';
import type { ModeRules, Passenger, SimEvent } from './types';

let nextPax = 70_000;
const crowd = (n: number): Passenger[] =>
  Array.from({ length: n }, () => ({ id: nextPax++, dest: 'off', origin: 1, bornTick: 0 }));
const world = (rules: Partial<ModeRules> = {}) =>
  makeWorld({
    rules: { upgrades: 'none', ...rules },
    stations: [
      ['res', 100, 100],
      ['off', 300, 100],
      ['ret', 500, 100],
    ],
  });

describe('detection', () => {
  test('ends on the very tick a timer fills, once, and nothing moves afterwards', () => {
    const w = world();
    w.stations[1]!.waiting = crowd(STATION_CAPACITY + 1);
    const ev: SimEvent[] = [];
    let full = -1;
    for (let i = 0; i < (CROWD_FILL_SECONDS + 5) * TICK_HZ && w.status === 'running'; i++) {
      step(w, [], ev);
      if (full < 0 && w.stations[1]!.crowd >= 1) full = w.tick;
    }
    expect(w.status).toBe('over');
    expect(w.tick).toBe(full);
    expect(ev.filter((e) => e.e === 'gameOver')).toEqual([{ tick: full, e: 'gameOver', station: 2 }]);
    const frozen = JSON.stringify(w);
    run(w, 600);
    expect(JSON.stringify(w)).toBe(frozen);
  });

  test('several full on the same tick: the lowest id is the cause', () => {
    const w = world();
    for (const s of [w.stations[2]!, w.stations[1]!]) s.crowd = 1;
    checkGameOver(w, []);
    expect(w.over!.cause).toBe(2);
  });

  test.each<[string, Partial<ModeRules>]>([
    ['gameOver off', { gameOver: false }],
    ["'giveUp' (Endless)", { overflow: 'giveUp' }],
    ["'ignore' (Zen)", { overflow: 'ignore' }],
  ])('%s: a full timer never ends the run', (_name, rules) => {
    const w = world(rules);
    w.stations[0]!.crowd = 1;
    w.stations[0]!.waiting = crowd(STATION_CAPACITY + 1);
    run(w, 10);
    expect([w.status, w.over]).toEqual(['running', null]);
  });
});

test('the summary: score, duration, cause, top 3 stations and lines, weekly series', () => {
  const w = world();
  w.tick = 2 * TICKS_PER_WEEK + 123;
  w.stats.delivered = 57;
  w.stats.weekly = [
    { delivered: 20, waiting: 3, lines: 1, trains: 1 },
    { delivered: 45, waiting: 9, lines: 2, trains: 3 },
  ];
  const st = (spawned: number, delivered: number) => ({
    spawned,
    delivered,
    peakWaiting: 0,
    crowdSeconds: 0,
  });
  w.stats.stations = { 1: st(10, 5), 2: st(3, 30), 3: st(15, 0), 9: st(30, 3), 4: st(1, 1) }; // 9 was removed
  const ln = (riders: number) => ({ riders, deliveries: 0, distance: 0 });
  w.stats.lines = { 5: ln(10), 6: ln(30), 7: ln(10), 8: ln(50) };
  w.stations[2]!.crowd = 1;
  checkGameOver(w, []);
  expect(w.over).toEqual({
    score: 57,
    ticks: 2 * TICKS_PER_WEEK + 123,
    cause: 3,
    busiest: [2, 9, 1], // 33, 33 (tie: lower id first), then 15 vs 15: station 1 before 3
    topLines: [
      { line: 8, share: 0.5 },
      { line: 6, share: 0.3 },
      { line: 5, share: 0.1 }, // tie with 7: lower id
    ],
    weekly: w.stats.weekly,
  });
  expect(w.over!.weekly).not.toBe(w.stats.weekly); // its own copy
  expect(JSON.parse(JSON.stringify(w.over))).toEqual(w.over); // plain data
});

test('a real run with nobody carrying passengers ends, with a weekly series to show', () => {
  const w = makeWorld({ spawn: true, rules: { upgrades: 'none' } });
  for (let i = 0; i < 2 * 60 * 60 * TICK_HZ && w.status === 'running'; i++) step(w, [], []);
  expect(w.status).toBe('over');
  expect(w.over!.score).toBe(0);
  expect(w.over!.topLines).toEqual([]);
  expect(w.over!.busiest).toHaveLength(3);
  expect(w.stations.find((s) => s.id === w.over!.cause)!.crowd).toBe(1);
});
