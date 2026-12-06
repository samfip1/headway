// Auto quality's steps (PERF-005), driven by synthetic frame times.
import { expect, test } from 'vitest';
import { createAuto, FAST_MS, qualityFor, SLOW_MS, STEPS, UP_AFTER_MS, WINDOW_MS } from './quality';

/** An Auto at `start`, and a way to feed it `secs` of frames `ms` apart that each take `spent` ms. */
function setup(start = 0) {
  const steps: number[] = [];
  const auto = createAuto(start, (s) => steps.push(s));
  const run = (secs: number, ms: number, spent = ms / 2) => {
    for (let t = 0; t < secs * 1000; t += ms) auto.frame(ms, spent);
  };
  return { steps, run };
}
const at60 = 1000 / 60;

test('slow frames step down one window at a time, through cap, glow and heat, and stop at the bottom', () => {
  const { steps, run } = setup();
  run(WINDOW_MS / 1000 - 0.1, at60, SLOW_MS + 5);
  expect(steps).toEqual([]); // not a whole window yet
  run(0.2, at60, SLOW_MS + 5);
  expect(steps).toEqual([1]);
  run(20, at60, SLOW_MS + 5);
  expect(steps).toEqual([1, 2, 3, 4]);
  expect(STEPS.map((q) => [q.cap, q.glow, q.heat])).toEqual([
    [2, true, true],
    [1.5, true, true],
    [1, true, true],
    [1, false, true],
    [1, false, false],
  ]);
});

test('frames that come slowly step down even when their own work is light (a busy GPU)', () => {
  const { steps, run } = setup();
  run(WINDOW_MS / 1000, 1000 / 30, 4);
  expect(steps).toEqual([1]);
});

test('it steps back up only after UP_AFTER_MS of fast windows, and the 12–20 ms band holds still', () => {
  const { steps, run } = setup(3);
  run(UP_AFTER_MS / 1000 - WINDOW_MS / 1000, at60, FAST_MS - 4);
  expect(steps).toEqual([]);
  run(WINDOW_MS / 1000, at60, FAST_MS - 4);
  expect(steps).toEqual([2]);
  run(60, at60, (FAST_MS + SLOW_MS) / 2); // between the two: neither
  expect(steps).toEqual([2]);
  // A slow window breaks the run of fast ones
  run(UP_AFTER_MS / 1000 - WINDOW_MS / 1000, at60, 4);
  run(WINDOW_MS / 1000, at60, SLOW_MS + 5);
  run(UP_AFTER_MS / 1000 - WINDOW_MS / 1000, at60, 4);
  expect(steps).toEqual([2, 3]);
});

test('no see-saw: a step up the next window undoes is not tried again', () => {
  // This device can't keep up at step 1 and is easy at step 2, so it could flip between them forever
  let step = 1;
  const steps: number[] = [];
  const auto = createAuto(step, (s) => steps.push((step = s)));
  for (let t = 0; t < 120_000; t += at60) auto.frame(at60, step <= 1 ? SLOW_MS + 5 : 4);
  expect(steps).toEqual([2, 1, 2]);
});

test('a hidden tab’s gap is not a frame', () => {
  const steps: number[] = [];
  const auto = createAuto(0, (s) => steps.push(s));
  for (let i = 0; i < 1000; i++) auto.frame(0, SLOW_MS + 5);
  expect(steps).toEqual([]);
});

test('the choices', () => {
  expect(qualityFor('auto', 0)).toBe(STEPS[0]);
  expect(qualityFor('auto', 1).cap).toBe(1.5); // a phone's start
  expect(qualityFor('high').cap).toBe(3);
  expect(qualityFor('battery')).toEqual({ cap: 1, glow: false, heat: true, minFrameMs: 1000 / 30 });
});
