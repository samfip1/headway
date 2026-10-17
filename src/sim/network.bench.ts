import { expect, test } from 'vitest';
import { graphFor } from './network';
import { int, seedStreams } from './rng';
import { makeWorld } from './testing';

// NET-001 budget: rebuilding the graph at the stress size (60 stations, 7 lines) takes under 0.1 ms.
test('network graph rebuild', async ({ bench }) => {
  const r = seedStreams(5).map;
  const w = makeWorld({
    stations: Array.from(
      { length: 60 },
      () => ['res', int(r, 0, 1600), int(r, 0, 1000)] as ['res', number, number],
    ),
  });
  for (let l = 0; l < 7; l++) {
    const stops = Array.from({ length: 12 }, (_, i) => 1 + ((l * 9 + i * 5) % 60));
    w.lines.push({ id: 100 + l, slot: l, stops, loop: l % 3 === 0, crossings: 0 });
  }
  const result = await bench('60 stations × 7 lines', () => {
    w.netVersion++;
    graphFor(w);
  }).run();
  expect(result.latency.mean).toBeLessThan(0.1);
});
