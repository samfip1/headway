import { describe, expect, test } from 'vitest';
import { float, hashString, int, jitter, pick, seedStreams, u32, weighted } from './rng';
import type { RngState } from './types';

const take = (s: RngState, n: number) => Array.from({ length: n }, () => u32(s));

describe('sequences', () => {
  // Golden values: if these change, every saved replay and daily challenge changes with them.
  // They were cross-checked against a BigInt port of PractRand's reference sfc32 when recorded.
  test('seed 1 produces the recorded first 5 outputs on every stream', () => {
    const s = seedStreams(1);
    expect(take(s.map, 5)).toEqual([647275419, 720736219, 2935747679, 3959590554, 1760388915]);
    expect(take(s.demand, 5)).toEqual([2085361529, 674169848, 3300320968, 3292135170, 488901015]);
    expect(take(s.offers, 5)).toEqual([751486098, 2739533283, 4268443339, 2449386071, 3571628652]);
  });

  test('streams are independent: drawing from one leaves the others untouched', () => {
    const a = seedStreams(5),
      b = seedStreams(5);
    take(a.map, 1000);
    expect(take(a.demand, 10)).toEqual(take(b.demand, 10));
    expect(take(a.offers, 10)).toEqual(take(b.offers, 10));
  });

  test('different seeds and different streams give different sequences', () => {
    const s = seedStreams(5);
    expect(take(s.map, 5)).not.toEqual(take(s.demand, 5));
    expect(take(seedStreams(5).map, 5)).not.toEqual(take(seedStreams(6).map, 5));
  });

  test('a JSON round trip of the state continues the exact same sequence', () => {
    const s = seedStreams(99).demand;
    take(s, 37);
    const copy: RngState = JSON.parse(JSON.stringify(s));
    expect(take(copy, 100)).toEqual(take(s, 100));
  });
});

describe('helpers', () => {
  test('int(0, 9) is uniform: χ² over 100 000 draws is below the p = 0.001 critical value', () => {
    const s = seedStreams(2024).map;
    const counts = Array.from({ length: 10 }, () => 0);
    for (let i = 0; i < 100_000; i++) counts[int(s, 0, 9)]! += 1;
    const chi2 = counts.reduce((sum, c) => sum + (c - 10_000) ** 2 / 10_000, 0);
    expect(chi2).toBeLessThan(27.88); // df = 9
    expect(counts.every((c) => c > 0)).toBe(true); // both ends of the inclusive range occur
  });

  test('weighted respects proportions within ±2 % and never picks a zero weight', () => {
    const s = seedStreams(7).map;
    const w = { res: 0.55, off: 0.25, ret: 0.2, hos: 0 };
    const counts = { res: 0, off: 0, ret: 0, hos: 0 };
    for (let i = 0; i < 100_000; i++) counts[weighted(s, w)]++;
    expect(counts.hos).toBe(0);
    for (const k of ['res', 'off', 'ret'] as const)
      expect(Math.abs(counts[k] / 100_000 - w[k])).toBeLessThan(0.02);
  });

  test('float, jitter and pick stay in range; bad input throws', () => {
    const s = seedStreams(3).map;
    for (let i = 0; i < 10_000; i++) {
      const f = float(s),
        j = jitter(s, 10, 0.2);
      expect(f >= 0 && f < 1 && j >= 8 && j < 12).toBe(true);
    }
    expect(['x', 'y']).toContain(pick(s, ['x', 'y']));
    expect(() => pick(s, [])).toThrow();
    expect(() => weighted(s, { a: 0 })).toThrow();
  });

  test('every helper draws exactly one number, so draw counts never depend on game state', () => {
    const ref = seedStreams(11).offers;
    const s = seedStreams(11).offers;
    float(s);
    int(s, 0, 3);
    pick(s, [1, 2, 3]);
    weighted(s, { a: 1, b: 2 });
    jitter(s, 5, 0.1);
    take(ref, 5);
    expect(s).toEqual(ref);
  });

  test('hashString is 32-bit FNV-1a (published test vectors)', () => {
    expect(hashString('')).toBe(0x811c9dc5);
    expect(hashString('a')).toBe(0xe40c292c);
    expect(hashString('foobar')).toBe(0xbf9cf968);
  });
});
