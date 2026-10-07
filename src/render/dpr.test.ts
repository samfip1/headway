import { expect, test } from 'vitest';
import { backingSize, watchDpr } from './dpr';

test('CSS size × dpr, rounded, when the browser gives no device-pixel box', () => {
  expect(backingSize({ w: 800, h: 600 }, 1, 2)).toEqual({ w: 800, h: 600, scale: 1 });
  expect(backingSize({ w: 800.4, h: 600.6 }, 2, 2)).toEqual({ w: 1601, h: 1201, scale: 1601 / 800.4 });
});

test('the quality cap limits the backing store', () => {
  expect(backingSize({ w: 400, h: 300 }, 3, 2)).toMatchObject({ w: 800, h: 600, scale: 2 });
  expect(backingSize({ w: 400, h: 300 }, 3, 1)).toMatchObject({ w: 400, h: 300, scale: 1 });
});

test('the exact device-pixel box wins under the cap, and is ignored above it', () => {
  expect(backingSize({ w: 333.5, h: 100 }, 2, 2, { w: 667, h: 200 })).toEqual({ w: 667, h: 200, scale: 2 });
  expect(backingSize({ w: 400, h: 300 }, 3, 2, { w: 1200, h: 900 })).toMatchObject({ w: 800, h: 600 });
});

test('a device box that disagrees with CSS × dpr (DPR emulation) is not trusted', () => {
  expect(backingSize({ w: 640, h: 360 }, 2, 2, { w: 640, h: 360 })).toMatchObject({
    w: 1280,
    h: 720,
    scale: 2,
  });
});

test('never zero-sized (a hidden canvas)', () => {
  expect(backingSize({ w: 0, h: 0 }, 2, 2)).toEqual({ w: 1, h: 1, scale: 2 });
});

test('watchDpr re-arms its one-value media query after each change, and stop removes it', () => {
  const live = new Set<() => void>();
  const queries: string[] = [];
  const g = globalThis as unknown as { matchMedia: unknown; devicePixelRatio: number };
  g.devicePixelRatio = 1;
  g.matchMedia = (q: string) => {
    queries.push(q);
    return {
      addEventListener: (_: string, fn: () => void) => live.add(fn),
      removeEventListener: (_: string, fn: () => void) => live.delete(fn),
    };
  };
  let calls = 0;
  const stop = watchDpr(() => calls++);
  for (const dpr of [2, 1.5]) {
    const [fire] = live; // the browser fires once, then drops the { once } listener
    live.clear();
    g.devicePixelRatio = dpr;
    fire!();
  }
  expect(calls).toBe(2);
  expect(queries).toEqual(['(resolution: 1dppx)', '(resolution: 2dppx)', '(resolution: 1.5dppx)']);
  stop();
  expect(live.size).toBe(0);
});
