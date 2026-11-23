// Achievements (PROG-007): every check with a run that earns it and one that doesn't, the tally the events build,
// storing what's earned, and real games, played by the bot, that earn them.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { type AchievementCtx, ACHIEVEMENTS } from '@/content/achievements';
import { CITIES } from '@/content/cities';
import { streak } from '@/persist/challenges';
import { get as getRecords, parse as parseRecords, recordGame } from '@/persist/records';
import { decide } from '@/sim/bot';
import { TICKS_PER_DAY, TICKS_PER_WEEK } from '@/sim/clock';
import { applyCommand } from '@/sim/commands';
import { grant } from '@/sim/inventory';
import { rulesFor } from '@/sim/modes';
import { runEnded } from '@/sim/progression';
import { step } from '@/sim/step';
import { makeWorld } from '@/sim/testing';
import type { SimEvent, World } from '@/sim/types';
import { createWorld } from '@/sim/world';
import { award, earned, KEY, newlyEarned, newTally, tallyEvents } from './achievements';

const ctx = (change: (c: AchievementCtx) => void = () => {}): AchievementCtx => {
  const c: AchievementCtx = {
    world: makeWorld({
      stations: [
        ['res', 0, 0],
        ['off', 200, 0],
      ],
      lines: [[0, 1]],
    }),
    mode: 'classic',
    records: parseRecords(null),
    tally: newTally(),
    streak: 0,
  };
  change(c);
  return c;
};
const w = (c: AchievementCtx) => c.world as World;
const stops = (n: number) => Array.from({ length: n }, (_, i) => i);

/** For each achievement: what a run that just earns it looks like, and one that falls short. */
const CASES: Record<string, [earn: (c: AchievementCtx) => void, miss: (c: AchievementCtx) => void]> = {
  'first-commute': [(c) => (w(c).stats.delivered = 1), () => {}],
  'five-hundred': [(c) => (w(c).stats.delivered = 500), (c) => (w(c).stats.delivered = 499)],
  'one-thousand': [(c) => (w(c).stats.delivered = 1000), (c) => (w(c).stats.delivered = 999)],
  'fifteen-weeks': [(c) => (w(c).tick = 15 * TICKS_PER_WEEK), (c) => (w(c).tick = 15 * TICKS_PER_WEEK - 1)],
  'six-lines': [
    (c) => (c.world = makeWorld({ city: big(), stations: grid(12), lines: pairs(6) })),
    (c) => (c.world = makeWorld({ city: big(), stations: grid(12), lines: pairs(5) })),
  ],
  'loop-line': [(c) => (w(c).lines[0]!.loop = true), () => {}],
  'island-hopper': [
    (c) => Object.assign(w(c).inv, { crossings: 1, owned: { ...w(c).inv.owned, crossings: 6 } }),
    (c) => Object.assign(w(c).inv, { crossings: 2, owned: { ...w(c).inv.owned, crossings: 6 } }),
  ],
  'change-here': [(c) => (w(c).stats.transfers = 100), (c) => (w(c).stats.transfers = 99)],
  'two-lines-only': [
    (c) => ((w(c).stats.delivered = 500), (c.tally.mostLines = 2)),
    (c) => ((w(c).stats.delivered = 500), (c.tally.mostLines = 3)),
  ],
  'rush-hour-hero': [(c) => (c.tally.cleanRushes = 3), (c) => (c.tally.cleanRushes = 2)],
  'night-owl': [(c) => (c.tally.night = 100), (c) => (c.tally.night = 99)],
  'every-city': [
    (c) => (c.records.best = Object.fromEntries(Object.keys(CITIES).map((id) => [`${id}/classic`, 1]))),
    (c) =>
      (c.records.best = Object.fromEntries(
        Object.keys(CITIES)
          .slice(1)
          .map((id) => [`${id}/endless`, 1]),
      )),
  ],
  'seven-in-a-row': [(c) => (c.streak = 7), (c) => (c.streak = 6)],
  'close-call': [(c) => (c.tally.closeCall = true), () => {}],
  'long-way-round': [
    (c) => (c.world = makeWorld({ city: big(), stations: grid(20), lines: [stops(20)] })),
    (c) => (c.world = makeWorld({ city: big(), stations: grid(19), lines: [stops(19)] })),
  ],
};
function big() {
  const c = makeWorld().city;
  return { ...c, water: [], maxLines: 6, start: { ...c.start, lines: 6 } };
}
function grid(n: number): [import('@/sim/types').Symbol, number, number][] {
  return Array.from({ length: n }, (_, i) => [
    i % 2 ? 'off' : 'res',
    100 + (i % 5) * 150,
    100 + Math.floor(i / 5) * 150,
  ]);
}
function pairs(n: number) {
  return Array.from({ length: n }, (_, i) => [2 * i, 2 * i + 1]);
}

describe('each check', () => {
  test('every achievement has a case, and the ids are unique', () => {
    expect(Object.keys(CASES).sort()).toEqual(ACHIEVEMENTS.map((a) => a.id).sort());
    expect(ACHIEVEMENTS.filter((a) => a.secret).length).toBe(2); // UI-020 shows two as "???"
  });
  for (const a of ACHIEVEMENTS)
    test(a.id, () => {
      const [earn, miss] = CASES[a.id]!;
      expect(a.check(ctx(earn))).toBe(true);
      expect(a.check(ctx(miss))).toBe(false);
    });
});

describe('the tally', () => {
  /** A batch every 4 ticks up to `end`, as frames bring them, each with its events. */
  const run = (rules: Partial<World['rules']>, events: SimEvent[], end = events.at(-1)?.tick ?? 0) => {
    const world = makeWorld({ rules, stations: [['res', 0, 0]] });
    const t = newTally();
    for (let tick = 0; tick < end + 4; tick += 4) {
      world.tick = tick;
      tallyEvents(
        t,
        events.filter((e) => e.tick > tick - 4 && e.tick <= tick),
        world,
      );
    }
    return t;
  };
  const day = (week: number, d = 0) => (week - 1) * TICKS_PER_WEEK + d * TICKS_PER_DAY;

  test('counts deliveries at night, with Living City on only', () => {
    const at = [100, 500, 550].map((t) => ({
      tick: day(1) + t,
      e: 'delivered' as const,
      station: 1,
      n: 3,
      line: 1,
    }));
    expect(run({ tides: true }, at).night).toBe(6); // 500 and 550 are in the night (80 % of 600 on)
    expect(run({ tides: false }, at).night).toBe(0);
  });

  test('counts clean rushes in a row from week 5; a warning in a rush starts it again', () => {
    const warn = (tick: number) => ({ tick, e: 'crowdWarn' as const, station: 1, level: 0.5 as const });
    // Monday of week 5: morning rush 90–210, evening 360–480. Tuesday's morning ends at 600 + 210.
    expect(run({ tides: true }, [], day(5) + 600 + 211).cleanRushes).toBe(3);
    expect(run({ tides: true }, [warn(day(5) + 400)], day(5) + 600 + 211).cleanRushes).toBe(1);
    expect(run({ tides: true }, [warn(day(5) + 300)], day(5) + 600 + 211).cleanRushes).toBe(3); // midday's isn't a rush
    expect(run({ tides: true }, [], day(4) + 600 + 211).cleanRushes).toBe(0); // week 4
    expect(run({ tides: false }, [], day(5) + 600 + 211).cleanRushes).toBe(0);
  });

  test('a close call is an 80 % warning and then a timer back at 0', () => {
    const ev = (e: 'crowdWarn' | 'crowdEnd', level?: 0.5 | 0.8): SimEvent =>
      e === 'crowdWarn' ? { tick: 10, e, station: 1, level: level! } : { tick: 20, e, station: 1 };
    expect(run({}, [ev('crowdWarn', 0.8), ev('crowdEnd')]).closeCall).toBe(true);
    expect(run({}, [ev('crowdWarn', 0.5), ev('crowdEnd')]).closeCall).toBe(false);
    expect(run({}, [ev('crowdWarn', 0.8)]).closeCall).toBe(false);
  });
});

describe('storing', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  test('earned once, with the time, and kept', () => {
    const c = ctx((c) => ((w(c).stats.delivered = 500), (c.tally.mostLines = 3)));
    expect(award(c, earned(), 1234).map((a) => a.id)).toEqual(['first-commute', 'five-hundred']);
    expect(earned()).toEqual({ 'first-commute': 1234, 'five-hundred': 1234 });
    expect(award(c)).toEqual([]);
  });

  test('none in Zen', () => {
    expect(
      newlyEarned(
        ctx((c) => ((w(c).stats.delivered = 500), (c.mode = 'zen'))),
        {},
      ),
    ).toEqual([]);
  });

  test('a bad store reads as nothing earned', () => {
    for (const bad of ['{', '[]', '{"v":2,"got":{}}', '{"v":1,"got":null}'])
      expect((localStorage.setItem(KEY, bad), earned())).toEqual({});
    localStorage.setItem(KEY, '{"v":1,"got":{"loop-line":5,"x":"y"}}');
    expect(earned()).toEqual({ 'loop-line': 5 });
  });
});

/** The bot plays `weeks` of Verrow in Endless with every event tallied; what it earns along the way. */
function botEarns(
  seed: number,
  weeks: number,
  rules: Partial<World['rules']> = {},
  setup?: (w: World) => void,
) {
  const world = createWorld(seed, CITIES.verrow!, rulesFor('endless', { tides: true, ...rules }));
  setup?.(world);
  const c: AchievementCtx = {
    world,
    mode: 'endless',
    records: parseRecords(null),
    tally: newTally(),
    streak: 0,
  };
  const have: Record<string, number> = {};
  const ev: SimEvent[] = [];
  while (!runEnded(world) && world.tick < weeks * TICKS_PER_WEEK) {
    ev.length = 0;
    if (world.tick % 15 === 0 || world.offer)
      for (let i = 0, cmd; i < 20 && (cmd = decide(world)); i++) applyCommand(world, cmd, ev);
    step(world, [], ev);
    tallyEvents(c.tally, ev, world);
    for (const a of newlyEarned(c, have)) have[a.id] = world.tick;
  }
  return Object.keys(have);
}

describe('every one can be earned', () => {
  test('by the bot, in 16 weeks of Endless in Verrow', () => {
    const all = new Set([1, 2, 3].flatMap((seed) => botEarns(seed, 16)));
    for (const id of [
      'first-commute',
      'five-hundred',
      'one-thousand',
      'fifteen-weeks',
      'change-here',
      'rush-hour-hero',
      'night-owl',
      'close-call',
      'long-way-round',
    ])
      expect(all, id).toContain(id);
  });

  test('by the bot, held to two lines as the "Two lines" challenge does', () => {
    expect(botEarns(1, 20, { lineCap: 2 })).toContain('two-lines-only');
  });

  test('by the bot, given the lines and bridges three good weeks would', () => {
    const got = botEarns(1, 10, {}, (w) => (grant(w, 'lines', 3), grant(w, 'crossings', 4)));
    expect(got).toContain('six-lines');
    expect(got).toContain('island-hopper');
  });

  test('a line closed into a loop through the real command', () => {
    const c = ctx((c) => {
      c.world = makeWorld({
        stations: [
          ['res', 0, 0],
          ['off', 200, 0],
          ['ret', 100, 150],
        ],
        lines: [[0, 1, 2]],
      });
      const [a] = w(c).stations;
      const ev: SimEvent[] = [];
      applyCommand(w(c), { t: 'line.extend', line: w(c).lines[0]!.id, end: 'tail', stop: a!.id }, ev);
      expect(ev.filter((e) => e.e === 'rejected')).toEqual([]);
    });
    expect(ACHIEVEMENTS.find((a) => a.id === 'loop-line')!.check(c)).toBe(true);
  });

  test('every city, through the records a game in each leaves; seven days through the streak', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
    for (const id of Object.keys(CITIES)) {
      const g = createWorld(1, CITIES[id]!, rulesFor('classic'));
      g.stats.delivered = 1;
      recordGame(g, 'classic');
    }
    const c = ctx((c) => (c.records = getRecords()));
    vi.unstubAllGlobals();
    expect(ACHIEVEMENTS.find((a) => a.id === 'every-city')!.check(c)).toBe(true);
    const week = new Set(Array.from({ length: 7 }, (_, i) => `1970-01-0${i + 1}`));
    expect(streak((k) => week.has(k), new Date(Date.UTC(1970, 0, 7)))).toBe(7);
  });
});
