// The reference-scenario benchmarks (PERF-002, tech spec §15): one tick of `step`, a full routing rebuild and
// hashWorld, all on stressWorld(). Each result is written to bench-results/<name>.json. With BENCH_BASELINE set to
// a folder of earlier results, the run prints both side by side and fails if a median is more than 20 % slower.
import { expect, test, type TestContext } from 'vitest';
import { TICK_HZ } from '@/content/balance';
import { cloneWorld, hashWorld } from './hash';
import { routingFor } from './routing';
import { step } from './step';
import { stressWorld } from './testing';
import type { SimEvent } from './types';

const BASELINE: string | undefined = import.meta.env.BENCH_BASELINE;
const SLOWER = 1.2;

async function measure(
  bench: TestContext['bench'],
  name: string,
  fn: () => void,
  opts: Parameters<TestContext['bench']>[1] = {},
) {
  const now = bench(name, { ...opts, writeResult: `bench-results/${name}.json` }, fn);
  if (!BASELINE) return now.run();
  const was = `${name} (baseline)`;
  const results = await bench.compare(now, bench.from(was, `${BASELINE}/${name}.json`));
  const p50 = results.get(name).latency.p50;
  expect(p50, `${name}: median more than 20 % slower than the baseline`).toBeLessThanOrEqual(
    results.get(was).latency.p50 * SLOWER,
  );
  return results.get(name);
}

test('step, one tick of the reference scenario', async ({ bench }) => {
  const built = stressWorld();
  let w = cloneWorld(built);
  let ticks = 0;
  const ev: SimEvent[] = [];
  const result = await measure(
    bench,
    'step',
    () => {
      ev.length = 0;
      step(w, [], ev);
    },
    {
      // Passengers pile up from 600 to about 900 in a game minute; then it starts again from the built world
      beforeEach() {
        if (++ticks % (60 * TICK_HZ) === 0) w = cloneWorld(built);
      },
    },
  );
  expect(result.latency.p50).toBeLessThan(0.25); // tech spec §15
});

test('routingFor, a full rebuild at the reference scenario', async ({ bench }) => {
  const w = stressWorld();
  const result = await measure(bench, 'routing', () => {
    w.netVersion++;
    routingFor(w);
  });
  expect(result.latency.mean).toBeLessThan(1); // ROUTE-001
});

test('hashWorld at the reference scenario', async ({ bench }) => {
  const w = stressWorld();
  const result = await measure(bench, 'hash', () => void hashWorld(w));
  expect(result.latency.mean).toBeLessThan(1); // CORE-004
});
