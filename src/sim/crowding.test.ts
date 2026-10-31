import { describe, expect, test } from 'vitest';
import {
  CROWD_DRAIN_SECONDS,
  CROWD_FILL_SECONDS,
  GIVE_UP_CROWD_RESET,
  INTERCHANGE_CAPACITY,
  STATION_CAPACITY,
  TICK_HZ,
} from '@/content/balance';
import { updateCrowding } from './progression';
import { makeWorld } from './testing';
import type { ModeRules, Passenger, SimEvent, World } from './types';

let nextPax = 50_000;
const crowd = (n: number): Passenger[] =>
  Array.from({ length: n }, () => ({ id: nextPax++, dest: 'off', origin: 1, bornTick: 0 }));
const world = (overflow: ModeRules['overflow'] = 'timer') =>
  makeWorld({ rules: { overflow, gameOver: false }, stations: [['res', 100, 100]] });
/** Tick the crowding system until `done` (at most `max` ticks); returns ticks taken and the events. */
function tickUntil(w: World, done: () => boolean, max: number): { ticks: number; ev: SimEvent[] } {
  const ev: SimEvent[] = [];
  let ticks = 0;
  for (; ticks < max && !done(); ticks++) {
    w.tick++;
    updateCrowding(w, ev);
  }
  return { ticks, ev };
}

describe('timer', () => {
  test(`fills in ${CROWD_FILL_SECONDS} s over capacity and drains in ${CROWD_DRAIN_SECONDS} s, ±1 tick`, () => {
    const w = world();
    const s = w.stations[0]!;
    s.waiting = crowd(STATION_CAPACITY + 1);
    const fill = tickUntil(w, () => s.crowd >= 1, 10_000).ticks;
    expect(Math.abs(fill - CROWD_FILL_SECONDS * TICK_HZ)).toBeLessThanOrEqual(1);
    s.waiting = crowd(STATION_CAPACITY); // at capacity is not over it
    const drain = tickUntil(w, () => s.crowd === 0, 10_000).ticks;
    expect(Math.abs(drain - CROWD_DRAIN_SECONDS * TICK_HZ)).toBeLessThanOrEqual(1);
  });

  test('an interchange fills only past its larger capacity', () => {
    const w = world();
    const s = Object.assign(w.stations[0]!, { interchange: true, waiting: crowd(INTERCHANGE_CAPACITY) });
    tickUntil(w, () => false, 300);
    expect(s.crowd).toBe(0);
    s.waiting.push(...crowd(1));
    tickUntil(w, () => false, 300);
    expect(s.crowd).toBeGreaterThan(0);
  });

  test('events fire on transitions only: start, each warning once, end; warnings re-arm below 0.4', () => {
    const w = world();
    const s = w.stations[0]!;
    const full = crowd(STATION_CAPACITY + 1);
    const calm = crowd(0);
    const kinds = (ev: SimEvent[]) => ev.map((e) => (e.e === 'crowdWarn' ? `warn ${e.level}` : e.e));
    s.waiting = full;
    expect(kinds(tickUntil(w, () => s.crowd >= 0.85, 10_000).ev)).toEqual([
      'crowdStart',
      'warn 0.5',
      'warn 0.8',
    ]);
    s.waiting = calm;
    tickUntil(w, () => s.crowd <= 0.45, 10_000);
    s.waiting = full;
    expect(kinds(tickUntil(w, () => s.crowd >= 0.9, 10_000).ev)).toEqual([]); // never went below 0.4
    s.waiting = calm;
    expect(kinds(tickUntil(w, () => s.crowd < 0.39, 10_000).ev)).toEqual([]);
    s.waiting = full;
    expect(kinds(tickUntil(w, () => s.crowd >= 0.85, 10_000).ev)).toEqual(['warn 0.5', 'warn 0.8']);
    s.waiting = calm;
    expect(kinds(tickUntil(w, () => s.crowd === 0, 10_000).ev)).toEqual(['crowdEnd']);
    expect(kinds(tickUntil(w, () => false, 300).ev)).toEqual([]); // no spam at rest
  });
});

describe('overflow modes', () => {
  test("'timer' (Classic): a full timer stays full for game-over detection", () => {
    const w = world('timer');
    const s = Object.assign(w.stations[0]!, { waiting: crowd(STATION_CAPACITY + 3) });
    tickUntil(w, () => false, (CROWD_FILL_SECONDS + 10) * TICK_HZ);
    expect(s.crowd).toBe(1);
    expect(s.waiting).toHaveLength(STATION_CAPACITY + 3);
  });

  test("'giveUp' (Endless): at full, the longest-waiting excess leave, counted as lost, and the timer drops", () => {
    const w = world('giveUp');
    const q = crowd(STATION_CAPACITY + 3);
    const s = Object.assign(w.stations[0]!, { waiting: [...q] });
    tickUntil(w, () => s.waiting.length === STATION_CAPACITY, 10_000);
    expect(s.waiting).toEqual(q.slice(3));
    expect(w.stats.lost).toBe(3);
    expect(s.crowd).toBe(GIVE_UP_CROWD_RESET);
  });

  test("'ignore' (Zen): the timer never fills", () => {
    const w = world('ignore');
    const s = Object.assign(w.stations[0]!, { waiting: crowd(50) });
    const { ev } = tickUntil(w, () => false, 120 * TICK_HZ);
    expect(s.crowd).toBe(0);
    expect(ev).toEqual([]);
  });
});
