// The bed's mood (SOUND-003): busier with trains, brighter in a rush, darker at night, low once the run is over.
import { expect, test } from 'vitest';
import { CITIES } from '@/content/cities';
import { rulesFor } from '@/sim/modes';
import { tideRow } from '@/sim/tides';
import type { TideRow, Train, World } from '@/sim/types';
import { createWorld } from '@/sim/world';
import { ENDED, mood } from './ambient';

const city = CITIES.verrow!;
const world = (tides = true) => createWorld(1, city, rulesFor('classic', { tides }));
/** The world at the first tick of the week in `row`. */
function at(w: World, row: TideRow): World {
  let tick = 0;
  while (tideRow(tick) !== row) tick++;
  return { ...w, tick };
}

test('the hum opens in a rush and closes at dawn and night, round the city’s own pitch', () => {
  const w = world();
  const hz = (row: TideRow) => mood(at(w, row), city.ambient).hz;
  expect(hz('mid')).toBe(city.ambient!.hum);
  expect(hz('am')).toBeGreaterThan(hz('mid'));
  expect(hz('pm')).toBeGreaterThan(hz('mid'));
  expect(hz('dawn')).toBeLessThan(hz('mid'));
  expect(hz('night')).toBeLessThan(hz('dawn'));
  // With tides off there is no rush to hear, but night still falls
  const flat = world(false);
  expect(mood(at(flat, 'am'), city.ambient).hz).toBe(hz('mid'));
  expect(mood(at(flat, 'night'), city.ambient).hz).toBe(hz('night'));
});

test('more trains make a busier hum, up to full; a run over drops the bed', () => {
  const w = world();
  const busy = (n: number) => mood({ ...w, trains: Array<Train>(n) }, city.ambient).busy;
  expect(busy(0)).toBe(0);
  expect(busy(3)).toBeGreaterThan(0);
  expect(busy(6)).toBeGreaterThan(busy(3));
  expect(busy(100)).toBe(1);
  expect(mood(w, city.ambient).level).toBe(1);
  expect(mood({ ...w, status: 'over' }, city.ambient).level).toBe(ENDED);
});

test('a city without a bed of its own still hums', () => {
  expect(mood(world(), undefined).hz).toBeGreaterThan(0);
});
