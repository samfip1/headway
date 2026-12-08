// The area chart's geometry (UI-021): the paths for one point, all zeros and nothing, and the axis's round maximum.
import { expect, test } from 'vitest';
import { areaPaths, niceMax } from './AreaChart';

const x = (i: number) => 10 + i * 20;
const y = (v: number) => 100 - v * 10;

test('a line through the points, and the area under it closed along the baseline', () => {
  expect(areaPaths([0, 5, 2], x, y, 100)).toEqual({
    line: 'M10,100L30,50L50,80',
    area: 'M10,100L30,50L50,80L50,100L10,100Z',
  });
});

test('one point: a lone move for the dot to mark, and no area', () => {
  expect(areaPaths([3], x, y, 100)).toEqual({ line: 'M10,70', area: '' });
});

test('nothing: no paths', () => {
  expect(areaPaths([], x, y, 100)).toEqual({ line: '', area: '' });
});

test('all zeros: a flat line on the baseline, its area empty but closed', () => {
  const max = niceMax(0);
  expect(max).toBe(1);
  const { line, area } = areaPaths([0, 0, 0], x, (v) => 100 - (v / max) * 88, 100);
  expect(line).toBe('M10,100L30,100L50,100');
  expect(area).toBe('M10,100L30,100L50,100L50,100L10,100Z');
});

test('the y axis tops out at the largest value rounded up to a half step of its power of ten', () => {
  expect([0, 1, 3, 7, 10, 11, 48, 120, 300, 310, 999, 1001].map(niceMax)).toEqual([
    1, 1, 3, 7, 10, 15, 50, 150, 300, 350, 1000, 1500,
  ]);
});
