// Commute Tides' clock and table (TIDES-001): the parts of the day start on the product spec's shares to the tick,
// Saturday and Sunday are the weekend, the factors are the spec's, and with tides off everything is 1.
import { describe, expect, test } from 'vitest';
import { DEFAULT_TIDES } from '@/content/balance';
import { CITIES } from '@/content/cities';
import { validateCity } from './city';
import { TICKS_PER_DAY } from './clock';
import { rulesFor } from './modes';
import { tideFactor, tidePhase, tideRow } from './tides';
import type { Symbol } from './types';
import { createWorld } from './world';

const D = TICKS_PER_DAY; // 600

describe('tidePhase', () => {
  // Dawn 0–15 %, morning rush 15–35 %, midday 35–60 %, evening rush 60–80 %, night 80–100 % (product spec §8.1)
  test.each([
    [0, 'dawn', 0],
    [89, 'dawn', 89 / 90],
    [90, 'am', 0],
    [150, 'am', 0.5],
    [209, 'am', 119 / 120],
    [210, 'mid', 0],
    [359, 'mid', 149 / 150],
    [360, 'pm', 0],
    [479, 'pm', 119 / 120],
    [480, 'night', 0],
    [599, 'night', 119 / 120],
    [600, 'dawn', 0],
    [D * 23 + 90, 'am', 0], // any day, any week
  ] as const)('tick %d is %s, t = %d', (tick, phase, t) => {
    expect(tidePhase(tick)).toMatchObject({ phase, t });
  });

  test('Saturday and Sunday are the weekend, Monday to Friday aren’t', () => {
    const days = Array.from({ length: 14 }, (_, d) => tidePhase(d * D + 300).weekend);
    expect(days).toEqual([
      false,
      false,
      false,
      false,
      false,
      true,
      true,
      false,
      false,
      false,
      false,
      false,
      true,
      true,
    ]);
    expect(tidePhase(5 * D - 1).weekend).toBe(false); // Friday's last tick
    expect(tidePhase(7 * D - 1).weekend).toBe(true); // Sunday's last
  });

  test('the weekend has no rushes: its daytime is one row, dawn and night stay', () => {
    const sat = 5 * D;
    expect([0, 90, 210, 360, 480].map((t) => tideRow(sat + t))).toEqual([
      'dawn',
      'weekend',
      'weekend',
      'weekend',
      'night',
    ]);
    expect(tideRow(90)).toBe('am');
  });
});

describe('tideFactor', () => {
  const tidal = createWorld(1, CITIES.verrow!, rulesFor('classic', { tides: true }));
  const flat = createWorld(1, CITIES.verrow!, rulesFor('classic', { tides: false }));
  const SYMS: Symbol[] = ['res', 'off', 'ret', 'hos', 'uni', 'sta', 'air', 'prk', 'hbr'];

  test('the product spec’s table', () => {
    const spawn = (s: Symbol, t: number) => tideFactor(tidal, 'spawn', s, t);
    const dest = (s: Symbol, t: number) => tideFactor(tidal, 'dest', s, t);
    expect([spawn('res', 100), spawn('off', 100), spawn('ret', 100)]).toEqual([2.2, 1, 1]); // morning
    expect([spawn('off', 300), spawn('ret', 300)]).toEqual([1, 1]); // midday ×1.0
    expect([spawn('off', 400), spawn('res', 400)]).toEqual([2.2, 1]); // evening
    expect(SYMS.map((s) => spawn(s, 500))).toEqual(SYMS.map(() => 0.5)); // night ×0.5 overall
    expect(spawn('res', 5 * D + 100)).toBe(1); // no rush on Saturday morning
    expect(dest('off', 100)).toBeGreaterThan(1);
    expect(dest('ret', 100)).toBeGreaterThan(1);
    expect(dest('res', 400)).toBeGreaterThan(dest('off', 100)); // "strongly"
    expect([dest('sta', 500), dest('air', 500)].every((f) => f > 1)).toBe(true);
    expect(['ret', 'prk', 'sta'].every((s) => dest(s as Symbol, 5 * D + 300) > 1)).toBe(true);
  });

  test('neutral with tides off, at every hour, for every symbol', () => {
    for (let t = 0; t < 7 * D; t += 30)
      for (const s of SYMS) {
        expect(tideFactor(flat, 'spawn', s, t)).toBe(1);
        expect(tideFactor(flat, 'dest', s, t)).toBe(1);
      }
  });

  test('a city’s tide strength scales each factor’s distance from 1, and 0 leaves none (CITY-004)', () => {
    const at = (tideStrength: number) =>
      createWorld(1, { ...CITIES.verrow!, tideStrength }, rulesFor('classic', { tides: true }));
    expect(tideFactor(at(2), 'spawn', 'res', 100)).toBeCloseTo(3.4); // 1 + 2 × 1.2
    expect(tideFactor(at(0.5), 'spawn', 'res', 100)).toBeCloseTo(1.6);
    expect(tideFactor(at(2), 'spawn', 'res', 500)).toBe(0); // night's 0.5, doubled, stops at none
    for (let t = 0; t < 7 * D; t += 30)
      for (const s of SYMS) expect(tideFactor(at(0), 'spawn', s, t)).toBe(1);
    expect(tideFactor(at(1), 'spawn', 'res', 100)).toBe(2.2); // exactly the table, so old replays hold
  });

  test('a city’s own table: Port Calla’s evening rush is stronger', () => {
    const port = createWorld(1, CITIES['port-calla']!, rulesFor('classic', { tides: true }));
    expect(tideFactor(port, 'spawn', 'off', 400)).toBeGreaterThan(tideFactor(tidal, 'spawn', 'off', 400));
    expect(tideFactor(port, 'spawn', 'res', 100)).toBe(2.2); // the rest is the default
  });
});

describe('the validator', () => {
  const verrow = CITIES.verrow!;
  test('takes the default and Port Calla’s tables', () => {
    expect(validateCity({ ...verrow, tides: DEFAULT_TIDES })).toMatchObject({
      ok: true,
      city: { tides: DEFAULT_TIDES },
    });
    expect(validateCity(CITIES['port-calla'])).toMatchObject({ ok: true });
  });

  test.each([
    [
      'a missing row',
      { ...DEFAULT_TIDES, spawn: { ...DEFAULT_TIDES.spawn, night: undefined } },
      'tides.spawn.night',
    ],
    [
      'a negative factor',
      { ...DEFAULT_TIDES, dest: { ...DEFAULT_TIDES.dest, am: { others: -1 } } },
      'tides.dest.am.others',
    ],
    [
      'an unknown symbol',
      { ...DEFAULT_TIDES, dest: { ...DEFAULT_TIDES.dest, am: { by: { zoo: 2 } } } },
      'tides.dest.am.by.zoo',
    ],
    [
      'an unknown row',
      { ...DEFAULT_TIDES, spawn: { ...DEFAULT_TIDES.spawn, lunch: {} } },
      'tides.spawn.lunch',
    ],
  ])('refuses %s', (_, tides, path) => {
    const r = validateCity({ ...verrow, tides });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors.map((e) => e.path)).toContain(path);
  });
});
