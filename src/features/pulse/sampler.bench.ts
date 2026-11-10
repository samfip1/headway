// One Pulse sample at the reference scenario (PULSE-001: under 0.3 ms). Written to bench-results/pulse.json.
import { expect, test } from 'vitest';
import { PULSE_SAMPLE_S, TICK_HZ } from '@/content/balance';
import { cloneWorld } from '@/sim/hash';
import { step } from '@/sim/step';
import { stressWorld } from '@/sim/testing';
import type { SimEvent } from '@/sim/types';
import { PulseSampler } from './sampler';

test('one Pulse sample at the reference scenario', async ({ bench }) => {
  const built = stressWorld();
  let w = cloneWorld(built);
  const p = new PulseSampler();
  p.update(w);
  const ev: SimEvent[] = [];
  let samples = 0;
  const result = await bench(
    'pulse',
    {
      writeResult: 'bench-results/pulse.json',
      // 0.5 s of game between samples, off the clock; back to the built world each game minute, as the step bench
      beforeEach() {
        if (++samples % (60 / PULSE_SAMPLE_S) === 0) {
          w = cloneWorld(built);
          p.update(w);
        }
        for (let i = 0; i < PULSE_SAMPLE_S * TICK_HZ; i++) {
          ev.length = 0;
          step(w, [], ev);
        }
      },
    },
    () => void p.update(w),
  ).run();
  expect(result.latency.p50).toBeLessThan(0.3);
});
