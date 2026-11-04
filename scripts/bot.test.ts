import { execFileSync } from 'node:child_process';
import { expect, test } from 'vitest';
import { CITIES } from '@/content/cities';
import { playUntil } from '@/sim/bot';
import { TICKS_PER_WEEK } from '@/sim/clock';
import { hashWorld } from '@/sim/hash';
import { rulesFor } from '@/sim/modes';
import { step } from '@/sim/step';
import { createWorld } from '@/sim/world';
import { decide, play, summarize } from './bot';

const SEEDS = [1, 2, 3];

test.each(Object.keys(CITIES))(
  '%s: over 3 seeds the bot plays real games and fewer than 5 % of its commands are refused',
  (city) => {
    const runs = SEEDS.map((seed) => play(seed, city));
    for (const r of runs) {
      expect(r.sent).toBeGreaterThan(10);
      expect(r.rejected / r.sent).toBeLessThan(0.05);
      expect(r.weeks).toBeGreaterThan(0);
      expect(r.score).toBeGreaterThan(0);
    }
  },
);

test('deciding never changes the world: the bot acts only through the commands it returns', () => {
  const w = createWorld(1, CITIES.verrow!, rulesFor('classic', { tides: false }));
  for (let i = 0; i < 3000; i++) {
    const before = hashWorld(w);
    const cmd = decide(w);
    expect(hashWorld(w)).toBe(before);
    step(w, cmd ? [cmd] : [], []);
  }
});

test('the report adds up', () => {
  const r = summarize(
    'verrow',
    false,
    SEEDS.map((s) => play(s, 'verrow')),
  );
  expect(r.seeds).toBe(3);
  expect(r.histogram.reduce((a, b) => a + b, 0)).toBe(3);
  expect(r.weeks.p10).toBeLessThanOrEqual(r.weeks.p50);
  expect(r.weeks.p50).toBeLessThanOrEqual(r.weeks.p90);
});

test('looking at the timers every few ticks leaves the game as one long playUntil plays it', () => {
  const run = play(2, 'port-calla', true);
  const w = createWorld(2, CITIES['port-calla']!, rulesFor('classic', { tides: true }));
  playUntil(w, 30 * TICKS_PER_WEEK);
  expect(run.weeks).toBe(w.tick / TICKS_PER_WEEK);
  expect(run.score).toBe(w.stats.delivered);
  expect(run.peakSd).toBeGreaterThan(0);
  expect(run.peakSd).toBeLessThan(0.5);
});

test('the CLI gives the same JSON report for the same seeds', () => {
  const run = () =>
    execFileSync(
      process.execPath,
      ['scripts/simulate.ts', '--seeds', '3', '--city', 'port-calla', '--json'],
      {
        encoding: 'utf8',
      },
    );
  const first = run();
  expect(JSON.parse(first)).toMatchObject({ city: 'port-calla', seeds: 3 });
  expect(run()).toBe(first);
});
