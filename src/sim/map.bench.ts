import { expect, test } from 'vitest';
import { TICKS_PER_WEEK } from './clock';
import { placeFirstStations, placeStation } from './map';
import { fixtureCity, makeWorld } from './testing';
import type { Vec, World } from './types';

// STATION-001 budget: under 0.2 ms per placement, in a week-10 city with 50 stations.
test('station placement', async ({ bench }) => {
  const w: World = makeWorld({
    city: { ...fixtureCity(), bounds: { w: 1600, h: 1000 }, center: { x: 800, y: 500 } },
  });
  const add = (pos: Vec) =>
    w.stations.push({
      id: w.nextId++,
      pos,
      symbol: 'res',
      bornTick: 0,
      waiting: [],
      interchange: false,
      crowd: 0,
      nextSpawnTick: 0,
    });
  placeFirstStations(w).forEach(add);
  w.tick = 10 * TICKS_PER_WEEK;
  while (w.stations.length < 50) add(placeStation(w, 'res', [])!);
  const result = await bench('placeStation', () => {
    placeStation(w, 'res', []);
  }).run();
  expect(result.latency.mean).toBeLessThan(0.2);
});
