import { expect, test } from 'vitest';
import { legsFor } from './line-geometry';
import { int, seedStreams } from './rng';
import { makeWorld } from './testing';

// LINE-003 budget: rebuilding 7 lines × 15 stops takes under 0.3 ms.
test('line geometry rebuild', async ({ bench }) => {
  const r = seedStreams(3).map;
  const stations = Array.from(
    { length: 105 },
    () => ['res', int(r, 0, 1600), int(r, 0, 1000)] as ['res', number, number],
  );
  const w = makeWorld({ stations });
  for (let l = 0; l < 7; l++) {
    w.lines.push({
      id: 1000 + l,
      slot: l,
      stops: Array.from({ length: 15 }, (_, i) => 1 + ((l * 15 + i * 7) % 105)),
      loop: false,
      crossings: 0,
    });
  }
  const result = await bench('7 lines × 15 stops', () => {
    w.netVersion++; // force a rebuild
    legsFor(w, 1000);
  }).run();
  expect(legsFor(w, 1006)!.stopAt).toHaveLength(15);
  expect(result.latency.mean).toBeLessThan(0.3); // ms
});
