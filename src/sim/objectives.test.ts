// Challenge objectives (DAILY-002): each kind's progress, success and failure on scripted worlds; the pipeline ending
// the run won or out of time. Every template played and replayed: features/daily/generate.test.ts.
import { describe, expect, test } from 'vitest';
import { TICK_HZ } from '@/content/balance';
import { CITIES } from '@/content/cities';
import { TICKS_PER_WEEK } from './clock';
import { evaluate, updateObjective } from './objectives';
import { runEnded } from './progression';
import { capacityOf } from './queues';
import { step } from './step';
import { makeWorld } from './testing';
import type { ObjectiveSpec, SimEvent, World } from './types';
import { createWorld } from './world';

const withObjective = (objective: ObjectiveSpec) =>
  makeWorld({
    stations: [
      ['res', 100, 100],
      ['off', 300, 100],
    ],
    rules: { objective },
  });
const crowd = (s: World['stations'][number], n: number) => {
  s.waiting.length = 0;
  for (let i = 0; i < n; i++) s.waiting.push({ id: 900 + i, dest: 'off', origin: s.id, bornTick: 0 });
};

test('no objective, nothing to evaluate', () => {
  expect(evaluate(makeWorld())).toBeNull();
});

describe('deliver N', () => {
  test('progress is the share delivered, and it is met at N', () => {
    const w = withObjective({ kind: 'deliver', n: 500 });
    expect(evaluate(w)).toEqual({ progress: 0, done: false, failed: false, label: '0 / 500 delivered' });
    w.stats.delivered = 312;
    expect(evaluate(w)).toMatchObject({ progress: 0.624, done: false, label: '312 / 500 delivered' });
    w.stats.delivered = 503;
    expect(evaluate(w)).toEqual({ progress: 1, done: true, failed: false, label: '500 / 500 delivered' });
  });

  test('within W weeks: failed once week W is over and N isn’t reached, never before', () => {
    const w = withObjective({ kind: 'deliver', n: 300, withinWeeks: 6 });
    w.stats.delivered = 299;
    w.tick = 6 * TICKS_PER_WEEK - 1;
    expect(evaluate(w)).toMatchObject({ failed: false, label: '299 / 300 delivered by week 6' });
    w.tick++;
    expect(evaluate(w)).toMatchObject({ done: false, failed: true });
    w.stats.delivered = 300; // reaching it at the last tick still counts
    expect(evaluate(w)).toMatchObject({ done: true, failed: false });
  });
});

test('survive W weeks: progress by the tick, met as week W ends', () => {
  const w = withObjective({ kind: 'survive', weeks: 8 });
  w.tick = 2 * TICKS_PER_WEEK;
  expect(evaluate(w)).toEqual({ progress: 0.25, done: false, failed: false, label: '2 / 8 weeks' });
  w.tick = 8 * TICKS_PER_WEEK - 1;
  expect(evaluate(w)!.done).toBe(false);
  w.tick++;
  expect(evaluate(w)).toEqual({ progress: 1, done: true, failed: false, label: '8 / 8 weeks' });
});

describe('every interchange below capacity for T minutes', () => {
  test('the clock waits for the first interchange, runs while none is over, and any overflow resets it', () => {
    const w = withObjective({ kind: 'calmInterchanges', minutes: 10 });
    const [a, b] = w.stations;
    for (let i = 0; i < 100; i++) updateObjective(w);
    expect(evaluate(w)).toMatchObject({ progress: 0, label: '0:00 / 10:00 calm' }); // no interchange yet
    a!.interchange = true;
    for (let i = 0; i < 75 * TICK_HZ; i++) updateObjective(w);
    expect(evaluate(w)).toMatchObject({ progress: 75 / 600, done: false, label: '1:15 / 10:00 calm' });
    crowd(b!, 40); // over capacity, but not an interchange: no matter
    crowd(a!, capacityOf(a!)); // full, not over
    updateObjective(w);
    expect(w.calm).toBe(75 * TICK_HZ + 1);
    crowd(a!, capacityOf(a!) + 1);
    updateObjective(w);
    expect(evaluate(w)).toMatchObject({ progress: 0, label: '0:00 / 10:00 calm' });
    crowd(a!, 0);
    for (let i = 0; i < 10 * 60 * TICK_HZ; i++) updateObjective(w);
    expect(evaluate(w)).toEqual({ progress: 1, done: true, failed: false, label: '10:00 / 10:00 calm' });
  });

  test('only such a challenge keeps the clock', () => {
    expect(createWorld(1, CITIES.verrow!, { ...makeWorld().rules }).calm).toBeUndefined();
    const w = withObjective({ kind: 'deliver', n: 5 });
    updateObjective(w);
    expect(w.calm).toBeUndefined();
  });
});

describe('in the pipeline', () => {
  test('met: the run is won, with a summary, and nothing moves after', () => {
    const w = withObjective({ kind: 'deliver', n: 10 });
    w.stats.delivered = 10;
    const ev: SimEvent[] = [];
    step(w, [], ev);
    expect(w.status).toBe('won');
    expect(runEnded(w)).toBe(true);
    expect(w.over).toMatchObject({ cause: null, result: 'won', score: 10 });
    expect(ev.find((e) => e.e === 'gameOver')).toEqual({
      tick: w.tick,
      e: 'gameOver',
      station: null,
      result: 'won',
    });
    const tick = w.tick;
    step(w, [{ t: 'line.create', stops: [1, 2] }], []);
    expect([w.tick, w.lines.length]).toEqual([tick, 0]);
  });

  test('out of time: the run is lost, with the reason', () => {
    const w = withObjective({ kind: 'deliver', n: 10, withinWeeks: 1 });
    const ev: SimEvent[] = [];
    while (!runEnded(w)) step(w, [], ev);
    expect(w.tick).toBe(TICKS_PER_WEEK);
    expect(w.status).toBe('over');
    expect(w.over).toMatchObject({ cause: null, result: 'outOfTime' });
  });

  test('a station that can’t cope still loses a challenge, as plain game over', () => {
    const w = withObjective({ kind: 'survive', weeks: 8 });
    w.stations[0]!.crowd = 1;
    crowd(w.stations[0]!, 20);
    step(w, [], []);
    expect(w.status).toBe('over');
    expect(w.over).toMatchObject({ cause: w.stations[0]!.id });
    expect(w.over!.result).toBeUndefined();
  });
});
