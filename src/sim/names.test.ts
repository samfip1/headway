import { expect, test } from 'vitest';
import { stationName } from './names';

test('a station keeps its name for a seed, and another seed renames the city', () => {
  const ids = Array.from({ length: 40 }, (_, i) => i + 1);
  const city = (seed: number) => ids.map((id) => stationName(seed, { id, symbol: 'res' }));
  expect(city(7)).toEqual(city(7));
  expect(city(8)).not.toEqual(city(7));
  expect(new Set(city(7)).size).toBeGreaterThan(30); // varied, not a handful repeated
  for (const name of city(7)) expect(name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
});

test('landmarks are named for what they are', () => {
  expect(stationName(7, { id: 3, symbol: 'hos' })).toMatch(/ Hospital$/);
  expect(stationName(7, { id: 3, symbol: 'hbr' })).toMatch(/ Harbour$/);
});
