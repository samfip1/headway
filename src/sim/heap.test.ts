import { expect, test } from 'vitest';
import { MinHeap } from './heap';
import { float, int, seedStreams } from './rng';

test('pops in key order, with each value and its key', () => {
  const h = new MinHeap();
  for (const [k, v] of [
    [5, 50],
    [1, 10],
    [3, 30],
    [1, 11],
    [4, 40],
  ] as const)
    h.push(k, v);
  const out: number[][] = [];
  while (h.size) out.push([h.pop(), h.lastKey]);
  expect(out.map(([, k]) => k)).toEqual([1, 1, 3, 4, 5]);
  expect(out.map(([v]) => v).slice(2)).toEqual([30, 40, 50]);
  expect(new Set(out.slice(0, 2).map(([v]) => v))).toEqual(new Set([10, 11]));
});

test('property: 500 random push/pop mixes agree with a sorted list', () => {
  const r = seedStreams(2).map;
  for (let n = 0; n < 500; n++) {
    const h = new MinHeap();
    const model: number[] = [];
    for (let i = 0; i < 60; i++) {
      if (model.length && int(r, 0, 2) === 0) {
        model.sort((a, b) => a - b);
        h.pop();
        expect(h.lastKey).toBe(model.shift());
      } else {
        const k = int(r, 0, 3) ? int(r, 0, 20) : float(r) * 20;
        h.push(k, i);
        model.push(k);
      }
      expect(h.size).toBe(model.length);
    }
    h.clear();
    expect(h.size).toBe(0);
  }
});
