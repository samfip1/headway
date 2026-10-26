// The calendar, derived from the tick with integer arithmetic only (PROG-001), so it never drifts.
import { DAY_SECONDS, DAYS_PER_WEEK, TICK_HZ } from '@/content/balance';

/** A tick that never comes, yet survives a JSON save (Infinity would become null). */
export const NEVER = Number.MAX_SAFE_INTEGER;

export const TICKS_PER_DAY = Math.round(DAY_SECONDS * TICK_HZ); // 600
export const TICKS_PER_WEEK = TICKS_PER_DAY * DAYS_PER_WEEK; // 4 200

/** Week (from 1), day of the week (0 = Mon … 6 = Sun) and how far through that day (0 ≤ dayFrac < 1). */
export function clockOf(tick: number): { week: number; day: number; dayFrac: number } {
  const inWeek = tick % TICKS_PER_WEEK;
  return {
    week: (tick - inWeek) / TICKS_PER_WEEK + 1,
    day: (inWeek - (inWeek % TICKS_PER_DAY)) / TICKS_PER_DAY,
    dayFrac: (inWeek % TICKS_PER_DAY) / TICKS_PER_DAY,
  };
}

/** True on the first tick of every week after the first: the moment a week has just ended. */
export function isWeekEnd(tick: number): boolean {
  return tick > 0 && tick % TICKS_PER_WEEK === 0;
}

/** Seconds of game time as a whole number of ticks. */
export const secondsToTicks = (seconds: number): number => Math.round(seconds * TICK_HZ);
