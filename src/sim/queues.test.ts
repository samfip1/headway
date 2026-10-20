import { expect, test } from 'vitest';
import { INTERCHANGE_CAPACITY, STATION_CAPACITY } from '@/content/balance';
import { capacityOf, moveWhere, overflow } from './queues';
import { int, seedStreams } from './rng';
import { makeWorld } from './testing';

test('capacity comes from balance, and is larger at an interchange; overflow is what exceeds it', () => {
  const s = makeWorld({ stations: [['res', 0, 0]] }).stations[0]!;
  expect(capacityOf(s)).toBe(STATION_CAPACITY);
  s.waiting = Array.from({ length: STATION_CAPACITY + 4 }, (_, i) => ({
    id: i,
    dest: 'off',
    origin: 1,
    bornTick: 0,
  }));
  expect(overflow(s)).toBe(4);
  s.interchange = true;
  expect(capacityOf(s)).toBe(INTERCHANGE_CAPACITY);
  expect(overflow(s)).toBe(0);
});

test('moves a subset in order, keeps the rest in order, and up to a limit', () => {
  const queue = [1, 2, 3, 4, 5, 6, 7, 8];
  const train = [100];
  const same = queue;
  expect(moveWhere(queue, train, (x) => x % 2 === 0, 3)).toBe(3);
  expect(train).toEqual([100, 2, 4, 6]);
  expect(queue).toEqual([1, 3, 5, 7, 8]);
  expect(queue).toBe(same); // compacted in place, not replaced
  expect(moveWhere(queue, null, (x) => x > 4)).toBe(3);
  expect(queue).toEqual([1, 3]);
});

test('front insertion puts the movers first, in their own order', () => {
  const riders = [10, 11, 12, 13];
  const queue = [1, 2, 3];
  expect(moveWhere(riders, queue, (x) => x !== 11, Infinity, true)).toBe(3);
  expect(queue).toEqual([10, 12, 13, 1, 2, 3]);
  expect(riders).toEqual([11]);
  expect(moveWhere(riders, queue, () => false, Infinity, true)).toBe(0);
  expect(queue).toEqual([10, 12, 13, 1, 2, 3]);
});

test('property: 2 000 random moves agree with filter-based reference', () => {
  const r = seedStreams(4).map;
  for (let n = 0; n < 2000; n++) {
    const from = Array.from({ length: int(r, 0, 12) }, () => int(r, 0, 9));
    const to = Array.from({ length: int(r, 0, 5) }, () => int(r, 10, 19));
    const cut = int(r, 0, 9);
    const limit = int(r, 0, 3) ? int(r, 0, 6) : Infinity;
    const front = int(r, 0, 1) === 1;
    const picked = from.filter((x) => x < cut).slice(0, limit);
    const rest = [...from];
    for (const p of picked) rest.splice(rest.indexOf(p), 1);
    const want = front ? [...picked, ...to] : [...to, ...picked];
    expect(moveWhere(from, to, (x) => x < cut, limit, front)).toBe(picked.length);
    expect(from).toEqual(rest);
    expect(to).toEqual(want);
  }
});
