import { describe, expect, test } from 'vitest';
import {
  BOUNDS_MARGIN,
  FIRST_STATIONS_SPACING,
  MAX_RADIUS_EXPANSIONS,
  MIN_STATION_SPACING,
  RADIUS_EXPANSION,
} from '@/content/balance';
import { TICKS_PER_WEEK } from './clock';
import { dist, inWater, pointInPolygon } from './geometry';
import { growthRadius, placeFirstStations, placeStation } from './map';
import { pick, seedStreams } from './rng';
import { fixtureCity, makeWorld } from './testing';
import type { CityConfig, SimEvent, Symbol, Vec, World } from './types';

const rect = (x0: number, y0: number, x1: number, y1: number): Vec[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
// A lake with an island, and a triangular airport zone out east (half of its bounding box is outside it).
const lakes: CityConfig = {
  ...fixtureCity(),
  id: 'lakes',
  bounds: { w: 1400, h: 900 },
  center: { x: 700, y: 450 },
  water: [rect(750, 300, 950, 550), rect(820, 380, 880, 460)],
  growth: { r0: 180, rPerWeek: 60 },
  landmarkZones: {
    air: [
      { x: 1100, y: 150 },
      { x: 1250, y: 150 },
      { x: 1100, y: 300 },
    ],
  },
};
const cities = [fixtureCity(), lakes];

const addStation = (w: World, symbol: Symbol, pos: Vec) =>
  w.stations.push({
    id: w.nextId++,
    pos,
    symbol,
    bornTick: w.tick,
    waiting: [],
    interchange: false,
    crowd: 0,
    nextSpawnTick: Number.MAX_SAFE_INTEGER,
  });

/** Every placement rule p breaks in w (checked before p is added). */
function violations(w: World, p: Vec): string[] {
  const out: string[] = [];
  let reach = growthRadius(w);
  for (let i = 0; i < MAX_RADIUS_EXPANSIONS; i++) reach *= RADIUS_EXPANSION;
  const { bounds, center, water } = w.city;
  if (dist(p, center) > reach) out.push('outside the growth radius');
  if (
    p.x < BOUNDS_MARGIN ||
    p.y < BOUNDS_MARGIN ||
    p.x > bounds.w - BOUNDS_MARGIN ||
    p.y > bounds.h - BOUNDS_MARGIN
  )
    out.push('inside the margin');
  if (inWater(p, water)) out.push('in water');
  if (w.stations.some((s) => dist(p, s.pos) < MIN_STATION_SPACING)) out.push('too close to a station');
  return out;
}

/** Opening trio, then 50 placements while the city grows a week every 5 (and, if asked, a line every 4). */
function grow(
  city: CityConfig,
  seed: number,
  check?: (w: World, p: Vec) => void,
  withLines = true,
): { w: World; skipped: number } {
  const w = makeWorld({ city, seed });
  placeFirstStations(w).forEach((p, i) => addStation(w, (['res', 'off', 'ret'] as const)[i]!, p));
  const r = seedStreams(seed).offers; // test-only choices, separate from the stream under test
  let skipped = 0;
  for (let n = 1; n <= 50; n++) {
    const symbol = pick<Symbol>(r, ['res', 'res', 'off', 'ret', 'air', 'hos']);
    const p = placeStation(w, symbol, []);
    if (!p) skipped++;
    else {
      check?.(w, p);
      addStation(w, symbol, p);
    }
    if (n % 5 === 0) w.tick += TICKS_PER_WEEK;
    if (withLines && n % 4 === 0 && w.lines.length < 7) {
      const stops = w.stations.slice(-3).map((s) => s.id);
      w.lines.push({ id: w.nextId++, slot: w.lines.length, stops, loop: false, crossings: 0 });
      w.netVersion++;
    }
  }
  return { w, skipped };
}

test('property: 1 000 seeds × 2 cities × 50 placements never break a rule', () => {
  let placed = 0;
  let skipped = 0;
  for (const city of cities) {
    for (let seed = 1; seed <= 1000; seed++) {
      skipped += grow(city, seed, (w, p) => {
        const bad = violations(w, p);
        if (bad.length) throw new Error(`${city.id} seed ${seed}: (${p.x}, ${p.y}) ${bad.join(', ')}`);
        placed++;
      }).skipped;
    }
  }
  expect(placed + skipped).toBe(2 * 1000 * 50);
  expect(skipped / (placed + skipped)).toBeLessThan(0.05);
});

test('the same seed grows the same city whatever lines the player builds; another seed does not', () => {
  const positions = (seed: number, withLines = true) =>
    grow(lakes, seed, undefined, withLines).w.stations.map((s) => s.pos);
  expect(positions(7)).toEqual(positions(7));
  expect(positions(7)).toEqual(positions(7, false));
  expect(positions(8)).not.toEqual(positions(7));
});

test('the growth radius is r0 in week 1 and widens by rPerWeek each week', () => {
  const w = makeWorld({ city: lakes });
  expect(growthRadius(w)).toBe(180);
  w.tick = 3 * TICKS_PER_WEEK - 1; // last tick of week 3
  expect(growthRadius(w)).toBe(180 + 2 * 60);
});

describe('placeFirstStations', () => {
  test.each(cities.map((c) => [c.id, c] as const))(
    '%s: within r0 and twice the spacing apart',
    (_id, city) => {
      for (let seed = 1; seed <= 200; seed++) {
        const ps = placeFirstStations(makeWorld({ city, seed }));
        for (const p of ps) expect(dist(p, city.center)).toBeLessThanOrEqual(city.growth.r0);
        for (let i = 0; i < 3; i++)
          expect(dist(ps[i]!, ps[(i + 1) % 3]!)).toBeGreaterThanOrEqual(
            MIN_STATION_SPACING * FIRST_STATIONS_SPACING,
          );
      }
    },
  );

  test('a city with no dry land throws', () => {
    const w = makeWorld({ city: { ...fixtureCity(), water: [rect(0, 0, 1000, 600)] } });
    expect(() => placeFirstStations(w)).toThrow("city 'fixture' has no room");
  });
});

describe('placeStation', () => {
  test('a landmark lands in its zone once the city reaches it (100 seeds)', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const w = makeWorld({ city: lakes, seed });
      w.tick = 10 * TICKS_PER_WEEK; // radius 180 + 9 × 60 = 720 covers the zone
      const p = placeStation(w, 'air', [])!;
      expect(pointInPolygon(p, lakes.landmarkZones!.air!)).toBe(true);
    }
  });

  test('a landmark whose zone is unusable falls back to anywhere that fits', () => {
    const zone = rect(860, 400, 870, 410);
    const w = makeWorld({
      city: { ...lakes, water: [rect(750, 300, 950, 550)], landmarkZones: { air: zone } },
    }); // zone in the lake
    const p = placeStation(w, 'air', [])!;
    expect(pointInPolygon(p, zone)).toBe(false);
    expect(violations(w, p)).toEqual([]);
  });

  test('a city’s own spacing keeps every station that far apart (CITY-004)', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const w = makeWorld({ city: { ...lakes, spacing: 110 }, seed });
      w.tick = 6 * TICKS_PER_WEEK;
      for (let i = 0; i < 12; i++) {
        const p = placeStation(w, 'res', []);
        if (!p) continue;
        for (const s of w.stations) expect(dist(p, s.pos)).toBeGreaterThanOrEqual(110);
        w.stations.push({ ...w.stations[0]!, id: 100 + i, pos: p });
      }
    }
  });

  test('when nothing fits it returns null and emits spawnSkipped', () => {
    const w = makeWorld({ city: { ...fixtureCity(), water: [rect(0, 0, 1000, 600)] } });
    w.tick = 123;
    const ev: SimEvent[] = [];
    expect(placeStation(w, 'res', ev)).toBeNull();
    expect(ev).toEqual([{ tick: 123, e: 'spawnSkipped', symbol: 'res' }]);
  });
});
