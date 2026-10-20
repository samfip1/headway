import { expect, test } from 'vitest';
import type { World } from '@/sim/types';
import { createPerfOverlay } from './perf-overlay';

// PERF-001 budget: the overlay costs under 0.2 ms a frame. At the reference scenario's size (tech spec §15: 60
// stations, 28 trains, about 600 passengers), averaged over frames, a quarter-second report included in every 15th.
test('the overlay per frame, reports included', async ({ bench }) => {
  const world = {
    stations: Array.from({ length: 60 }, () => ({ waiting: Array.from({ length: 6 }) })),
    trains: Array.from({ length: 28 }, () => ({ riders: Array.from({ length: 9 }) })),
  } as unknown as World;
  const out = { textContent: null as string | null };
  const p = createPerfOverlay(out, () => world);
  const result = await bench('frame()', () => p.frame(16.7, 0.4, 2, 1.2)).run();
  expect(out.textContent).toContain('612 passengers');
  expect(result.latency.mean).toBeLessThan(0.2);
});
