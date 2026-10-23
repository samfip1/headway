import { expect, test } from 'vitest';
import { SYMBOLS } from './city';
import { int, pick, seedStreams } from './rng';
import { routingFor } from './routing';
import { makeWorld } from './testing';
import type { Symbol } from './types';

// ROUTE-001 budget: recomputing every symbol's table at the stress size takes under 1 ms. Tech spec §7.5 sizes it
// at up to 80 stations and 7 lines; every symbol is present, so all 9 Dijkstras run.
test('routing table rebuild', async ({ bench }) => {
  const r = seedStreams(5).map;
  const w = makeWorld({
    stations: Array.from(
      { length: 80 },
      (_, i) =>
        [i < 9 ? SYMBOLS[i]! : pick(r, SYMBOLS), int(r, 0, 1600), int(r, 0, 1000)] as [
          Symbol,
          number,
          number,
        ],
    ),
  });
  for (let l = 0; l < 7; l++) {
    const stops = Array.from({ length: 16 }, (_, i) => 1 + ((l * 11 + i * 7) % 80));
    w.lines.push({ id: 100 + l, slot: l, stops, loop: l % 3 === 0, crossings: 0 });
  }
  const result = await bench('80 stations × 7 lines × 9 symbols', () => {
    w.netVersion++;
    routingFor(w);
  }).run();
  expect(result.latency.mean).toBeLessThan(1);
});
