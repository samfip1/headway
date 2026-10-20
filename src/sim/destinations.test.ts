import { describe, expect, test } from 'vitest';
import { LANDMARK_DEST_WEIGHT } from '@/content/balance';
import { LANDMARKS } from './city';
import { pickDestination } from './passengers';
import { int, pick, seedStreams } from './rng';
import { makeWorld } from './testing';
import type { Symbol, World } from './types';

/** A world whose stations have these symbols (positions don't matter here). */
const city = (symbols: Symbol[], seed = 1): World =>
  makeWorld({ seed, stations: symbols.map((s, i) => [s, 20 + (i % 20) * 40, 20 + Math.floor(i / 20) * 40]) });
const repeat = (s: Symbol, n: number): Symbol[] => Array.from({ length: n }, () => s);

describe('weights', () => {
  test('10 000 picks match √count for common symbols and 0.6 per landmark, within ±2 points', () => {
    const w = city([...repeat('res', 9), ...repeat('off', 4), 'ret', 'air', 'hos', 'off']); // 9 res, 5 off
    const weights = { res: 3, ret: 1, air: LANDMARK_DEST_WEIGHT, hos: LANDMARK_DEST_WEIGHT }; // from an office
    const total = Object.values(weights).reduce((a, b) => a + b, 0);
    const seen: Record<string, number> = {};
    for (let i = 0; i < 10_000; i++) {
      const d = pickDestination(w, 'off', 0)!;
      seen[d] = (seen[d] ?? 0) + 1;
    }
    expect(Object.keys(seen).sort()).toEqual(Object.keys(weights).sort());
    for (const [sym, weight] of Object.entries(weights))
      expect(Math.abs(seen[sym]! / 10_000 - weight / total)).toBeLessThan(0.02);
  });

  test('a station that arrives becomes a destination at once (the cache follows netVersion)', () => {
    const w = city(['res', 'off']);
    for (let i = 0; i < 50; i++) expect(pickDestination(w, 'res', 0)).toBe('off');
    w.stations.push({ ...w.stations[0]!, id: w.nextId++, symbol: 'uni', pos: { x: 900, y: 500 } });
    w.netVersion++; // as spawnStations does
    const picks = new Set(Array.from({ length: 200 }, () => pickDestination(w, 'res', 0)));
    expect(picks).toEqual(new Set(['off', 'uni']));
  });
});

describe('validity', () => {
  test('across 300 random maps, a destination is always on the map and never the origin', () => {
    const r = seedStreams(23).map;
    const all: Symbol[] = ['res', 'off', 'ret', ...LANDMARKS];
    for (let n = 0; n < 300; n++) {
      const symbols = Array.from({ length: int(r, 1, 12) }, () => pick(r, all));
      const w = city(symbols, n + 1);
      const present = new Set(symbols);
      for (const origin of present) {
        for (let k = 0; k < 20; k++) {
          const d = pickDestination(w, origin, 0);
          if (present.size === 1) expect(d).toBeUndefined();
          else {
            expect(present.has(d!)).toBe(true);
            expect(d).not.toBe(origin);
          }
        }
      }
    }
  });

  test('a single-symbol map yields no destination, yet still takes its one draw', () => {
    const w = city(repeat('res', 5));
    const before = { ...w.rng.demand };
    expect(pickDestination(w, 'res', 0)).toBeUndefined();
    expect(w.rng.demand).not.toEqual(before);
    const twin = city(['res', 'off']);
    pickDestination(twin, 'res', 0);
    expect(twin.rng.demand).toEqual(w.rng.demand); // one draw either way
  });
});
