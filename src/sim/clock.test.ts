import { expect, test } from 'vitest';
import { DAY_SECONDS, DAYS_PER_WEEK, TICK_HZ } from '@/content/balance';
import { clockOf, isWeekEnd, TICKS_PER_DAY, TICKS_PER_WEEK } from './clock';
import { makeWorld, run } from './testing';

test('a week is 7 × DAY_SECONDS × TICK_HZ ticks', () => {
  expect(TICKS_PER_DAY).toBe(DAY_SECONDS * TICK_HZ);
  expect(TICKS_PER_WEEK).toBe(DAYS_PER_WEEK * DAY_SECONDS * TICK_HZ);
});

test.each([
  [0, { week: 1, day: 0, dayFrac: 0 }],
  [TICKS_PER_DAY - 1, { week: 1, day: 0, dayFrac: (TICKS_PER_DAY - 1) / TICKS_PER_DAY }],
  [TICKS_PER_DAY, { week: 1, day: 1, dayFrac: 0 }],
  [TICKS_PER_WEEK - 1, { week: 1, day: 6, dayFrac: (TICKS_PER_DAY - 1) / TICKS_PER_DAY }],
  [TICKS_PER_WEEK, { week: 2, day: 0, dayFrac: 0 }],
  [10 * TICKS_PER_WEEK + 3 * TICKS_PER_DAY + 300, { week: 11, day: 3, dayFrac: 0.5 }],
])('clockOf(%i)', (tick, want) => {
  expect(clockOf(tick)).toEqual(want);
});

test('dayFrac rises through each day, then resets', () => {
  let prev = -1;
  for (let t = 0; t < TICKS_PER_DAY; t++) {
    const { dayFrac } = clockOf(t);
    expect(dayFrac).toBeGreaterThan(prev);
    prev = dayFrac;
  }
  expect(clockOf(TICKS_PER_DAY).dayFrac).toBe(0);
});

test('weeks end exactly every TICKS_PER_WEEK ticks, never at tick 0', () => {
  const ends: number[] = [];
  for (let t = 0; t <= 3 * TICKS_PER_WEEK + 1; t++) if (isWeekEnd(t)) ends.push(t);
  expect(ends).toEqual([TICKS_PER_WEEK, 2 * TICKS_PER_WEEK, 3 * TICKS_PER_WEEK]);
});

test('no drift: a run of a billion ticks lands on exact values', () => {
  const t = 1_000_000_000;
  expect(clockOf(t)).toEqual({
    week: Math.floor(t / TICKS_PER_WEEK) + 1,
    day: Math.floor((t % TICKS_PER_WEEK) / TICKS_PER_DAY),
    dayFrac: (t % TICKS_PER_DAY) / TICKS_PER_DAY,
  });
});

test('stepping a world through one week reaches week 2', () => {
  const w = makeWorld();
  run(w, TICKS_PER_WEEK);
  expect(clockOf(w.tick)).toEqual({ week: 2, day: 0, dayFrac: 0 });
});
