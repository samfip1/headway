import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CITIES } from '@/content/cities';
import { TICKS_PER_WEEK } from '@/sim/clock';
import type { CityConfig, World } from '@/sim/types';
import { bestKey, get, KEY, parse, recordGame } from './records';

/** A finished game: just what records read. */
const game = (cityId: string, delivered: number, tick = TICKS_PER_WEEK, rules = {}) =>
  ({ cityId, tick, rules, stats: { delivered } }) as unknown as World;
const city = (id: string, unlock?: CityConfig['unlock']): CityConfig => ({
  ...CITIES.verrow!,
  id,
  ...(unlock && { unlock }),
});
const CITIES_V1 = [
  city('verrow'),
  city('fords', { kind: 'deliver', n: 500 }),
  city('highmere', { kind: 'survive', weeks: 10 }),
];

let store: Map<string, string>;
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  store = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.unstubAllGlobals());

describe('best scores and totals', () => {
  it('a challenge counts in the totals, but its score is no Classic best (DAILY-002)', () => {
    recordGame(game('verrow', 120), 'classic');
    const challenge = game('verrow', 500, TICKS_PER_WEEK, { objective: { kind: 'deliver', n: 500 } });
    expect(recordGame(challenge, 'classic')).toMatchObject({ isNewBest: false, best: 120 });
    expect(get()).toMatchObject({ played: 2, delivered: 620 });
  });

  it('keep the best per city and mode, and count every game; they persist', () => {
    expect(recordGame(game('verrow', 120), 'classic')).toEqual({ isNewBest: true, best: 120, unlocked: [] });
    expect(recordGame(game('verrow', 80), 'classic')).toEqual({ isNewBest: false, best: 120, unlocked: [] });
    expect(recordGame(game('verrow', 120), 'classic').isNewBest).toBe(false); // equalling it isn't beating it
    expect(recordGame(game('port-calla', 50, 3.5 * TICKS_PER_WEEK), 'classic').isNewBest).toBe(true);
    expect(JSON.parse(store.get(KEY)!)).toEqual(get());
    expect(get()).toEqual({
      v: 1,
      best: { [bestKey('verrow', 'classic')]: 120, [bestKey('port-calla', 'classic')]: 50 },
      played: 4,
      delivered: 370,
      longestWeeks: 3.5,
      unlocked: [],
    });
  });

  it('a first game with nothing delivered is no new best', () => {
    expect(recordGame(game('verrow', 0), 'classic')).toEqual({ isNewBest: false, best: 0, unlocked: [] });
  });
});

describe('unlocks', () => {
  it('"deliver 500" opens exactly at 500 delivered in one game, in any city', () => {
    expect(recordGame(game('verrow', 499), 'classic', CITIES_V1).unlocked).toEqual([]);
    expect(recordGame(game('port-calla', 500), 'classic', CITIES_V1).unlocked).toEqual(['fords']);
    expect(recordGame(game('verrow', 900), 'classic', CITIES_V1).unlocked).toEqual([]); // once only
    expect(get().unlocked).toEqual(['fords']);
  });

  it('"survive 10 weeks" opens exactly at 10 weeks', () => {
    expect(recordGame(game('verrow', 1, 10 * TICKS_PER_WEEK - 1), 'classic', CITIES_V1).unlocked).toEqual([]);
    expect(recordGame(game('verrow', 1, 10 * TICKS_PER_WEEK), 'classic', CITIES_V1).unlocked).toEqual([
      'highmere',
    ]);
  });

  it('a custom map keeps its own best and opens nothing, however long or high (MODE-004)', () => {
    const r = recordGame(game('map-1', 900, 20 * TICKS_PER_WEEK), 'custom', CITIES_V1);
    expect(r).toEqual({ isNewBest: true, best: 900, unlocked: [] });
    expect(get()).toMatchObject({ best: { [bestKey('map-1', 'custom')]: 900 }, played: 1, longestWeeks: 0 });
    expect(recordGame(game('verrow', 1), 'classic', CITIES_V1).unlocked).toEqual([]);
  });

  it('many deliveries over several games open nothing', () => {
    for (let i = 0; i < 5; i++) recordGame(game('verrow', 400), 'classic', CITIES_V1);
    expect(get()).toMatchObject({ delivered: 2000, unlocked: [] });
  });
});

describe('bad data', () => {
  it('unreadable JSON or another version starts again, with a warning', () => {
    for (const raw of ['{"v":1,', '[]', '{"v":2,"played":9}']) {
      expect(parse(raw)).toEqual(parse(null));
      expect(warn).toHaveBeenCalledWith(expect.stringContaining(KEY));
    }
  });

  it('bad keys start empty, good ones are kept, unknown ones dropped', () => {
    const raw = {
      v: 1,
      best: { 'verrow/classic': 10, x: -1, y: 'a' },
      played: 'two',
      delivered: 30,
      unlocked: [1, 'fords'],
      extra: 1,
    };
    expect(parse(JSON.stringify(raw))).toEqual({
      v: 1,
      best: { 'verrow/classic': 10 },
      played: 0,
      delivered: 30,
      longestWeeks: 0,
      unlocked: ['fords'],
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('best.x, best.y, played'));
  });

  it('a game over still records over corrupt data, and storage that throws breaks nothing', () => {
    store.set(KEY, 'not json');
    expect(recordGame(game('verrow', 5), 'classic').isNewBest).toBe(true);
    expect(get().played).toBe(1);
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('off');
      },
      setItem: () => {
        throw new Error('off');
      },
    });
    expect(recordGame(game('verrow', 5), 'classic').isNewBest).toBe(true);
  });
});
