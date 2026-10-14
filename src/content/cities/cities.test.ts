import { expect, test } from 'vitest';
// oxlint-disable-next-line import/default
import tokens from '@/styles/tokens.css?raw';
import { validateCity } from '@/sim/city';
import { STATION_CAP, TICK_HZ } from '@/content/balance';
import { inWater } from '@/sim/geometry';
import { spawnStations } from '@/sim/map';
import { rulesFor } from '@/sim/modes';
import type { SimEvent } from '@/sim/types';
import { createWorld } from '@/sim/world';
import { CITIES } from '.';

const cities = Object.entries(CITIES);

test.each(cities)('%s validates strictly, unchanged, with every presentation field', (id, city) => {
  expect(validateCity(JSON.parse(JSON.stringify(city)))).toEqual({ ok: true, city });
  expect(city.id).toBe(id);
  expect(city.tagline && city.accent && city.ambient && city.difficulty).toBeTruthy();
  for (const poly of city.water) expect(poly.length).toBeLessThanOrEqual(120);
  expect(tokens).toContain(`--city-${city.accent}:`); // the accent names a real token
  expect(inWater(city.center, city.water)).toBe(false);
});

test('the two MVP cities differ where it matters', () => {
  const { verrow, 'port-calla': pc } = CITIES;
  expect([verrow!.crossingSkin, verrow!.start.crossings, verrow!.maxLines]).toEqual(['bridge', 3, 6]);
  expect([pc!.crossingSkin, pc!.start.crossings, pc!.maxLines]).toEqual(['tunnel', 2, 5]);
  expect(pc!.water).toHaveLength(3); // the sea and its two islands
});

test('the two V1 cities: harder, locked, and each with its own trouble (MAP-004)', () => {
  const { 'seven-fords': sf, highmere: hm } = CITIES;
  expect([sf!.crossingSkin, sf!.water.length, sf!.unlock]).toEqual([
    'bridge',
    7,
    { kind: 'deliver', n: 500 },
  ]);
  expect([hm!.crossingSkin, hm!.start.crossings, hm!.unlock]).toEqual([
    'tunnel',
    2,
    { kind: 'survive', weeks: 10 },
  ]);
  for (const c of [sf!, hm!]) expect(c.difficulty).toBeGreaterThanOrEqual(1.2); // reads Hard in City Select
  expect(sf!.tides!.spawn.weekend.others).toBeGreaterThan(1); // out on Saturday and Sunday
  expect(hm!.tides!.spawn.night.others).toBeGreaterThan(1); // the night tide
});

test('Highmere grows more landmarks than the usual chance would give it', () => {
  const landmarks = (city: (typeof cities)[number][1]) => {
    let n = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const w = createWorld(seed, city, rulesFor('classic', { tides: false }));
      const ev: SimEvent[] = [];
      while (w.nextStationTick < 8 * 4200) {
        w.tick = w.nextStationTick;
        spawnStations(w, ev);
      }
      n += w.stations.filter((s) => !['res', 'off', 'ret'].includes(s.symbol)).length;
    }
    return n;
  };
  const { landmarkChance: _, ...usual } = CITIES.highmere!;
  expect(landmarks(CITIES.highmere!)).toBeGreaterThan(landmarks(usual) * 1.3);
});

// The real spawn system on the real timeline (classic rules), stations only: 50 placed, none skipped.
test.each(cities)(
  '%s: 200 seeds each place 50 stations with none skipped',
  (_, city) => {
    const rules = rulesFor('classic', { tides: false });
    for (let seed = 1; seed <= 200; seed++) {
      const w = createWorld(seed, city, rules);
      const ev: SimEvent[] = [];
      for (let i = 0; i < 2 * STATION_CAP && w.stations.length < STATION_CAP; i++) {
        w.tick = w.nextStationTick;
        spawnStations(w, ev);
      }
      expect(
        ev.filter((e) => e.e === 'spawnSkipped'),
        `seed ${seed}`,
      ).toEqual([]);
      expect(w.stations.length, `seed ${seed}`).toBe(STATION_CAP);
      expect(w.tick / TICK_HZ / 60).toBeLessThan(60); // sanity: well within an hour of play
    }
  },
  60_000,
);
