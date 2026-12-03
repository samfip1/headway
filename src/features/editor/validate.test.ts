// Map validation (CITY-005): maps with known problems give the expected errors, each pointing at what to pick, and
// the checks are quick enough to run after every edit.
import { describe, expect, it } from 'vitest';
import { CITIES } from '@/content/cities';
import type { PresetStation, Vec } from '@/sim/types';
import { blankDraft, copyOf } from './state';
import { validateDraft } from './validate';

const at = (x: number, y: number, symbol: PresetStation['symbol'] = 'res'): PresetStation => ({
  pos: { x, y },
  symbol,
  week: 1,
});
const rect = (x0: number, y0: number, x1: number, y1: number): Vec[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

describe('validateDraft', () => {
  it('passes an empty map and a copy of every city', () => {
    expect(validateDraft(blankDraft())).toEqual([]);
    for (const c of Object.values(CITIES)) expect(validateDraft(copyOf(c))).toEqual([]);
  });

  it('names a station in the water, and picks it', () => {
    const d = { ...blankDraft(), water: [rect(700, 400, 900, 600)] };
    d.stations = [at(300, 300), at(500, 300, 'off'), at(800, 500, 'ret')];
    expect(validateDraft(d)).toEqual([
      { message: 'Station 3 must not be in water.', pick: { kind: 'stations', ids: [2] } },
    ]);
  });

  it('wants homes, offices and shops among the stations placed by hand', () => {
    const d = { ...blankDraft(), stations: [at(300, 300), at(500, 300), at(700, 300, 'hos')] };
    expect(validateDraft(d).map((p) => p.message)).toEqual([
      'No office station. Passengers need homes, offices and shops to travel between.',
      'No retail station. Passengers need homes, offices and shops to travel between.',
    ]);
  });

  it('fails a map with no room for the opening three, and says on how many seeds', () => {
    const b = blankDraft();
    // water everywhere but a 160 × 100 patch at the centre, too small for three stations 140 apart
    const { w, h } = b.bounds;
    const water = [rect(0, 0, w, 420), rect(0, 520, w, h), rect(0, 420, 700, 520), rect(860, 420, w, 520)];
    const d = { ...b, water };
    const [p] = validateDraft(d);
    expect(p?.message).toMatch(/^The first three stations don't fit on 50 of 50 starts\./);
    expect(p?.pick).toBeUndefined();
  });

  it('runs well inside 300 ms on the largest city', () => {
    const big = copyOf(
      Object.values(CITIES).reduce((a, c) => (c.bounds.w * c.bounds.h > a.bounds.w * a.bounds.h ? c : a)),
    );
    delete big.stations;
    validateDraft(big); // warm up
    const t = performance.now();
    validateDraft(big);
    expect(performance.now() - t).toBeLessThan(150);
  });
});
