import { expect, test } from 'vitest';
import type { World } from '@/sim/types';
import { createPerfOverlay } from './perf-overlay';

const world = {
  stations: [{ waiting: [1, 2] }, { waiting: [3] }],
  trains: [{ riders: [4, 5, 6] }],
} as unknown as World;

function setup(opts?: { commits?: boolean }) {
  const out = { textContent: null as string | null };
  const p = createPerfOverlay(out, () => world, opts);
  const frames = (n: number, ms: number, sim = 0.1, ticks = 2, render = 1) => {
    for (let i = 0; i < n; i++) p.frame(ms, sim, ticks, render);
  };
  const line = (label: string) => out.textContent?.split('\n').find((l) => l.startsWith(`${label}\t`));
  return { out, p, frames, line };
}

test('reports the last second 4 times a second: averages, the worst frame and what the world holds', () => {
  const t = setup();
  t.frames(12, 20);
  expect(t.out.textContent).toBeNull(); // 240 ms: not a full bucket yet
  t.frames(1, 20);
  expect(t.line('fps')).toBe('fps\t50, worst frame 20.0 ms');
  expect(t.line('frame')).toBe('frame\t20.0 ms');
  expect(t.line('sim')).toBe('sim\t0.10 ms, 2.0 ticks');
  expect(t.line('render')).toBe('render\t1.00 ms');
  expect(t.line('world')).toBe('world\t2 stations, 1 trains, 6 passengers');
});

test('a slow frame shows as the worst until it is more than a second old', () => {
  const t = setup();
  t.frames(1, 80);
  t.frames(13, 20); // fills the first bucket
  expect(t.line('fps')).toMatch(/worst frame 80\.0 ms/);
  t.frames(13 * 3, 20); // three more buckets: the slow one is still in the window
  expect(t.line('fps')).toMatch(/worst frame 80\.0 ms/);
  t.frames(13, 20); // and now it has dropped out
  expect(t.line('fps')).toBe('fps\t50, worst frame 20.0 ms');
});

test('counts React commits per second, or says it can’t', () => {
  const t = setup();
  for (let i = 0; i < 5; i++) t.p.commit();
  t.frames(52, 20); // four full buckets: 1040 ms
  expect(t.line('react')).toBe('react\t5 commits/s');
  const prod = setup({ commits: false });
  prod.frames(13, 20);
  expect(prod.line('react')).toBe('react\tdev builds only');
});

test('hidden, it writes nothing', () => {
  const t = setup();
  t.p.shown = false;
  t.frames(100, 20);
  expect(t.out.textContent).toBeNull();
});
