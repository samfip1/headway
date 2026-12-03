// Daily Dispatch history (DAILY-003): which attempt is kept, the 14 days of the strip, and the streak.
import { describe, expect, test } from 'vitest';
import { type Attempt, better, lastDays, streak } from './challenges';

const at = (iso: string) => new Date(iso);
const attempt = (won: boolean, progress: number, score: number): Attempt => ({
  won,
  progress,
  score,
  label: '',
});

test('the best attempt: a win, then further along, then more delivered', () => {
  const lost = attempt(false, 0.9, 400);
  const won = attempt(true, 1, 120);
  expect(better(lost, won)).toBe(won);
  expect(better(won, lost)).toBe(won);
  expect(better(attempt(false, 0.5, 900), lost)).toBe(lost);
  expect(better(attempt(false, 0.9, 380), lost)).toBe(lost);
  const same = attempt(false, 0.9, 400);
  expect(better(same, lost)).toBe(same); // a tie keeps the one already there
});

test('the strip is the last 14 UTC days, today last', () => {
  const days = lastDays(at('2026-12-08T23:30:00-05:00'), 14); // already the 9th in UTC
  expect(days).toHaveLength(14);
  expect([days[0], days[13]]).toEqual(['2026-11-26', '2026-12-09']);
  expect(lastDays(at('2026-03-01T12:00:00Z'), 3)).toEqual(['2026-02-27', '2026-02-28', '2026-03-01']);
});

describe('the streak', () => {
  const played =
    (...days: string[]) =>
    (k: string) =>
      days.includes(k);
  test('days in a row back from today', () => {
    expect(streak(played('2026-12-06', '2026-12-07', '2026-12-08'), at('2026-12-08T09:00:00Z'))).toBe(3);
    expect(streak(played('2026-12-05', '2026-12-07', '2026-12-08'), at('2026-12-08T09:00:00Z'))).toBe(2);
  });
  test('today not played yet keeps yesterday’s; a day missed ends it', () => {
    expect(streak(played('2026-12-06', '2026-12-07'), at('2026-12-08T23:00:00Z'))).toBe(2);
    expect(streak(played('2026-12-06'), at('2026-12-08T09:00:00Z'))).toBe(0);
    expect(streak(played(), at('2026-12-08T09:00:00Z'))).toBe(0);
  });
  test('it turns at UTC midnight', () => {
    const p = played('2026-12-08');
    expect(streak(p, at('2026-12-08T23:59:59Z'))).toBe(1);
    expect(streak(p, at('2026-12-09T00:00:00Z'))).toBe(1); // still yesterday's
    expect(streak(p, at('2026-12-10T00:00:00Z'))).toBe(0);
  });
});
