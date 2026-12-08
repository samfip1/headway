import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { pacer, type Rank } from './Announcer';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function paced() {
  const said: [string, Rank][] = [];
  const p = pacer(
    (text, rank) => said.push([text, rank]),
    () => Date.now(),
    2000,
  );
  return { said, add: p.add };
}

test('the first is said at once; one within 2 s waits for the rest of the 2 s', () => {
  const { said, add } = paced();
  add('a', 0);
  expect(said).toEqual([['a', 0]]);
  vi.advanceTimersByTime(500);
  add('b', 0);
  expect(said).toHaveLength(1);
  vi.advanceTimersByTime(1499);
  expect(said).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(said).toEqual([
    ['a', 0],
    ['b', 0],
  ]);
});

test('of those waiting, the most important is said, the newest among equals; game over goes at once', () => {
  const { said, add } = paced();
  add('first', 0);
  add('crowding 80 %', 1);
  add('week over', 0); // less important than what waits: dropped
  add('refused', 1); // as important and newer: replaces it
  vi.advanceTimersByTime(2000);
  expect(said.map(([t]) => t)).toEqual(['first', 'refused']);
  add('later', 0);
  add('game over', 2);
  expect(said.at(-1)).toEqual(['game over', 2]);
  vi.advanceTimersByTime(5000);
  expect(said).toHaveLength(3); // "later" lost to it
});
