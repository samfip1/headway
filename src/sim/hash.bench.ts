import { expect, test } from 'vitest';
import { SYMBOLS } from './city';
import { hashWorld } from './hash';
import { int, pick, seedStreams } from './rng';
import { makeWorld } from './testing';
import type { Symbol } from './types';

// CORE-004 budget: hashing a world with about 1 000 passengers takes under 1 ms. Stress size (tech spec §7.5):
// 80 stations and 7 lines, here with 12 waiting at every station and 7 full six-car trains.
test('hashWorld at the stress size', async ({ bench }) => {
  const r = seedStreams(9).map;
  const w = makeWorld({
    stations: Array.from(
      { length: 80 },
      () => [pick(r, SYMBOLS), int(r, 0, 1600), int(r, 0, 1000)] as [Symbol, number, number],
    ),
  });
  let id = 10_000;
  const pax = () => ({ id: id++, dest: pick(r, SYMBOLS), origin: 1, bornTick: int(r, 0, 5000) });
  for (const s of w.stations) for (let i = 0; i < 12; i++) s.waiting.push(pax());
  for (let l = 0; l < 7; l++) {
    w.lines.push({
      id: 100 + l,
      slot: l,
      stops: Array.from({ length: 12 }, (_, i) => 1 + ((l * 11 + i * 7) % 80)),
      loop: false,
      crossings: 0,
    });
    w.trains.push({
      id: 200 + l,
      line: 100 + l,
      dist: 123.456789,
      dir: 1,
      speed: 2.5,
      dwell: 0,
      cars: 6,
      riders: Array.from({ length: 42 }, pax),
      prev: { x: 1.5, y: 2.5 },
    });
  }
  const n =
    w.stations.reduce((a, s) => a + s.waiting.length, 0) + w.trains.reduce((a, t) => a + t.riders.length, 0);
  expect(n).toBeGreaterThanOrEqual(1000);
  const result = await bench(`${n} passengers`, () => void hashWorld(w)).run();
  expect(result.latency.mean).toBeLessThan(1);
});
