// Daily Dispatch seeds and challenges (DAILY-001): the same UTC date gives the same challenge everywhere, the day
// turns at UTC midnight, the weekly is harder, and every template makes rules a replay would accept.
import { describe, expect, test } from 'vitest';
import { CHALLENGES } from '@/content/challenges';
import { CITIES } from '@/content/cities';
import { replayOf } from '@/features/replay/format';
import { runReplay } from '@/features/replay/runner';
import { playUntil } from '@/sim/bot';
import { TICKS_PER_WEEK } from '@/sim/clock';
import { hashWorld } from '@/sim/hash';
import { rulesErrors } from '@/sim/modes';
import { runEnded } from '@/sim/progression';
import type { Command } from '@/sim/types';
import { createWorld } from '@/sim/world';
import { challengeFor, makeChallenge } from './generate';
import { dailySeed, dateOf, dayKey, weekKey } from './seed';

const at = (iso: string) => new Date(iso);

// Pinned: if one of these changes, everyone's challenge for that day changes with it.
test.each([
  ['2026-01-01', 'daily', 'verrow', 'Keep every interchange below capacity for 15 minutes.'],
  ['2026-01-01', 'weekly', 'verrow', 'Passengers come 1.5× as often. Survive 8 weeks.'],
  ['2026-03-29', 'weekly', 'verrow', 'Keep the network running for 11 weeks.'],
  ['2026-07-14', 'daily', 'port-calla', 'Passengers come 1.4× as often. Survive 6 weeks.'],
  ['2026-12-08', 'daily', 'verrow', 'Deliver 350 passengers within 10 weeks.'],
  ['2027-02-28', 'daily', 'port-calla', 'Keep the network running for 8 weeks.'],
] as const)('%s %s: %s, "%s"', (day, kind, city, text) => {
  const c = challengeFor(kind, at(`${day}T12:00:00Z`));
  expect([c.cityId, c.text]).toEqual([city, text]);
});

test('golden seeds and keys', () => {
  expect(challengeFor('daily', at('2026-12-08T12:00:00Z'))).toMatchObject({
    key: '2026-12-08',
    seed: 302132881,
    template: 'deliver',
    params: { n: 350, weeks: 10 },
    rules: { objective: { kind: 'deliver', n: 350, withinWeeks: 10 } },
  });
  expect(challengeFor('weekly', at('2026-12-08T12:00:00Z'))).toMatchObject({
    key: '2026-W50',
    seed: 2625101807,
    template: 'interchangeKeeper',
    params: { minutes: 25 },
  });
});

describe('the date is UTC', () => {
  test('the day turns at UTC midnight, whatever the local offset', () => {
    expect(dayKey(at('2026-12-08T23:59:59Z'))).toBe('2026-12-08');
    expect(dayKey(at('2026-12-09T00:00:00Z'))).toBe('2026-12-09');
    expect(dayKey(at('2026-12-08T20:30:00-05:00'))).toBe('2026-12-09'); // New York, evening
    expect(dayKey(at('2026-12-09T08:00:00+09:00'))).toBe('2026-12-08'); // Tokyo, morning
    expect(dailySeed(at('2026-12-08T20:30:00-05:00'))).toBe(dailySeed(at('2026-12-09T06:00:00Z')));
    expect(dailySeed(at('2026-12-08T23:59:59Z'))).not.toBe(dailySeed(at('2026-12-09T00:00:00Z')));
  });

  test.each([
    ['2026-12-07T00:00:00Z', '2026-W50'], // a Monday
    ['2026-12-13T23:59:59Z', '2026-W50'], // the Sunday after
    ['2026-12-14T00:00:00Z', '2026-W51'],
    ['2026-12-31T12:00:00Z', '2026-W53'], // 2026 has 53 weeks: it starts on a Thursday
    ['2027-01-03T12:00:00Z', '2026-W53'],
    ['2027-01-04T12:00:00Z', '2027-W01'],
    ['2024-12-30T12:00:00Z', '2025-W01'],
  ])('%s is in %s', (iso, week) => expect(weekKey(at(iso))).toBe(week));
});

test('a key back to a day in it, for links; anything else is null', () => {
  for (const key of ['2026-12-08', '2024-02-29', '2027-01-01'])
    expect(dayKey(dateOf('daily', key)!)).toBe(key);
  for (const key of ['2026-W50', '2026-W53', '2025-W01', '2027-W01'])
    expect(weekKey(dateOf('weekly', key)!)).toBe(key);
  for (const key of ['2026-02-30', '2026-13-01', '2026-12-8', 'today', '2026-W50'])
    expect(dateOf('daily', key)).toBeNull();
  for (const key of ['2027-W53', '2026-W00', '2026-W5', '2026-12-08'])
    expect(dateOf('weekly', key)).toBeNull();
  expect(challengeFor('weekly', dateOf('weekly', '2026-W50')!).key).toBe('2026-W50');
});

test('every template, daily and weekly, makes rules a replay accepts and a world can start from', () => {
  for (let seed = 0; seed < 600; seed++)
    for (const kind of ['daily', 'weekly'] as const) {
      const c = makeChallenge(seed, kind);
      expect(rulesErrors(c.rules)).toEqual([]);
      expect(c.text).not.toMatch(/undefined|NaN/);
      createWorld(c.seed, CITIES[c.cityId]!, c.rules);
    }
  const seen = new Set(Array.from({ length: 600 }, (_, s) => makeChallenge(s, 'daily').template));
  expect(seen).toEqual(new Set(CHALLENGES.map((t) => t.id))); // every template turns up
  for (const t of CHALLENGES)
    for (const r of Object.values(t.params))
      expect(Math.abs(r.hard - r.easy) / r.step).toBeGreaterThanOrEqual(1);
});

test('the weekly is harder: each parameter from the hard half of its range, the daily from the easy half', () => {
  for (let seed = 0; seed < 300; seed++) {
    const d = makeChallenge(seed, 'daily');
    const w = makeChallenge(seed, 'weekly');
    expect(w.template).toBe(d.template); // the same seed picks the same template, so they compare
    for (const [k, { easy, hard }] of Object.entries(CHALLENGES.find((t) => t.id === d.template)!.params)) {
      const toHard = (v: number) => Math.abs(v - easy) / Math.abs(hard - easy);
      expect(toHard(d.params[k]!)).toBeLessThan(0.5);
      expect(toHard(w.params[k]!)).toBeGreaterThanOrEqual(0.5);
    }
  }
});

test('no crossings starts with none; the others start with the city’s', () => {
  const none = Array.from({ length: 200 }, (_, s) => makeChallenge(s, 'daily')).find(
    (c) => c.template === 'noCrossings',
  )!;
  expect(none.text).toMatch(/^Start with no (bridges|tunnels)\. Deliver \d+ passengers\.$/);
  const w = createWorld(none.seed, CITIES[none.cityId]!, none.rules);
  expect([w.inv.crossings, w.inv.owned.crossings]).toEqual([0, 0]);
  const classic = createWorld(1, CITIES.verrow!, makeChallenge(0, 'daily').rules);
  expect(classic.inv.crossings).toBe(CITIES.verrow!.start.crossings);
});

test('every template’s objective decides a bot game, and its replay ends the same way (DAILY-002)', () => {
  for (const t of CHALLENGES) {
    let seed = 0;
    while (makeChallenge(seed, 'daily').template !== t.id) seed++;
    const c = makeChallenge(seed, 'daily');
    const world = createWorld(c.seed, CITIES[c.cityId]!, c.rules);
    const log: { tick: number; cmd: Command }[] = [];
    playUntil(world, 40 * TICKS_PER_WEEK, log);
    expect(runEnded(world), t.id).toBe(true);
    const file = replayOf({ world, log })!;
    const back = runReplay(file);
    expect([back.status, back.over?.result, hashWorld(back)], t.id).toEqual([
      world.status,
      world.over!.result,
      file.finalHash,
    ]);
  }
}, 60_000);
