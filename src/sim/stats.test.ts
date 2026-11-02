import { describe, expect, test } from 'vitest';
import { STATION_CAPACITY, TICK_HZ } from '@/content/balance';
import { applyCommand } from './commands';
import { TICKS_PER_WEEK } from './clock';
import { makeWorld, run } from './testing';
import type { ModeRules, World } from './types';

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const waiting = (w: World) => sum(w.stations.map((s) => s.waiting.length));
const riding = (w: World) => sum(w.trains.map((t) => t.riders.length));
/** Six stations on two lines that meet at 3 (only line b reaches uni and hos), passengers spawning. */
function scenario(overflow: ModeRules['overflow'] = 'timer'): World {
  const w = makeWorld({
    spawn: true,
    rules: { upgrades: 'none', gameOver: false, overflow },
    stations: [
      ['res', 100, 100],
      ['off', 300, 100],
      ['ret', 500, 100],
      ['uni', 100, 400],
      ['hos', 300, 400],
      ['res', 500, 400],
    ],
    lines: [
      [0, 1, 2],
      [3, 4, 5, 2],
    ],
  });
  w.nextStationTick = Number.MAX_SAFE_INTEGER;
  return w;
}

describe('counters', () => {
  test('every tick for 10 minutes: spawned = waiting + riding + delivered + lost, per-entity totals agree', () => {
    const w = scenario();
    const peak = new Map<number, number>();
    for (let i = 0; i < 10 * 60 * TICK_HZ; i++) {
      run(w, 1);
      expect(w.stats.spawned).toBe(waiting(w) + riding(w) + w.stats.delivered + w.stats.lost);
      for (const s of w.stations) peak.set(s.id, Math.max(peak.get(s.id) ?? 0, s.waiting.length));
    }
    const st = Object.values(w.stats.stations);
    const ln = Object.values(w.stats.lines);
    expect(w.stats.delivered).toBeGreaterThan(50);
    expect(sum(st.map((s) => s.spawned))).toBe(w.stats.spawned);
    expect(sum(st.map((s) => s.delivered))).toBe(w.stats.delivered);
    expect(sum(ln.map((l) => l.deliveries))).toBe(w.stats.delivered);
    expect(sum(ln.map((l) => l.riders))).toBeGreaterThanOrEqual(w.stats.delivered); // a change of line boards twice
    expect(w.stats.transfers).toBeGreaterThan(0); // 3 is where the lines meet
    for (const l of ln) expect(l.distance).toBeGreaterThan(1000);
    for (const s of w.stations) expect(w.stats.stations[s.id]!.peakWaiting).toBe(peak.get(s.id));
    expect(w.stations.some((s) => peak.get(s.id)! > s.waiting.length)).toBe(true); // queues did shrink
  });

  test('with no trains, queues overflow: peak waiting and crowd seconds count; Endless loses the excess', () => {
    for (const overflow of ['timer', 'giveUp'] as const) {
      const w = scenario(overflow);
      while (w.lines.length) applyCommand(w, { t: 'line.delete', line: w.lines[0]!.id }, []);
      run(w, 5 * 60 * TICK_HZ);
      const st = w.stats.stations[1]!;
      expect(st.peakWaiting).toBeGreaterThan(STATION_CAPACITY);
      expect(st.crowdSeconds).toBeGreaterThan(30);
      expect(w.stats.spawned).toBe(waiting(w) + riding(w) + w.stats.delivered + w.stats.lost);
      expect(w.stats.lost > 0).toBe(overflow === 'giveUp');
    }
  });

  test('line stats outlive the line', () => {
    const w = scenario();
    run(w, 2 * 60 * TICK_HZ);
    const id = w.lines[0]!.id;
    const before = { ...w.stats.lines[id]! };
    applyCommand(w, { t: 'line.delete', line: id }, []);
    run(w, 60 * TICK_HZ);
    expect(w.stats.lines[id]!.riders).toBeGreaterThanOrEqual(before.riders);
    expect(before.riders).toBeGreaterThan(0);
  });
});

test('a snapshot at each week end: running score, waiting, lines, trains', () => {
  const w = scenario();
  run(w, 2 * TICKS_PER_WEEK + 10);
  expect(w.stats.weekly).toHaveLength(2);
  const [w1, w2] = w.stats.weekly as [World['stats']['weekly'][0], World['stats']['weekly'][0]];
  expect(w1.delivered).toBeGreaterThan(0);
  expect(w2.delivered).toBeGreaterThan(w1.delivered);
  expect(w2).toMatchObject({ lines: 2, trains: 2 });
  expect(w2.waiting).toBeGreaterThanOrEqual(0);
});
