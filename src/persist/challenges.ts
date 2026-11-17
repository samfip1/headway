// Daily Dispatch history (DAILY-003, tech spec §11): a record per challenge in the `challenges` store, keyed by its
// day (`YYYY-MM-DD`) or ISO week (`YYYY-Www`). Every finished attempt counts, and the best one is kept. The streak is
// worked out from the daily records, never stored.
import { dayKey } from '@/features/daily/seed';
import { evaluate } from '@/sim/objectives';
import type { World } from '@/sim/types';
import { get, list, put } from './idb';

export interface Attempt {
  won: boolean;
  progress: number; // 0..1 towards the objective
  score: number; // delivered
  label: string; // "212 / 350 delivered by week 10"
}

export interface ChallengeRecord {
  v: 1;
  attempts: number;
  best: Attempt;
}

/** A win beats any loss; then the one further along; then the one that delivered more. */
export const better = (a: Attempt, b: Attempt): Attempt =>
  a.won !== b.won
    ? a.won
      ? a
      : b
    : a.progress !== b.progress
      ? a.progress > b.progress
        ? a
        : b
      : a.score >= b.score
        ? a
        : b;

const readable = (x: unknown): x is ChallengeRecord => (x as ChallengeRecord | undefined)?.v === 1;

export async function getRecord(key: string): Promise<ChallengeRecord | undefined> {
  const r = await get('challenges', key);
  return readable(r) ? r : undefined;
}

/** Every record there is, by key. Days and weeks both: their keys never look alike. */
export async function allRecords(): Promise<Map<string, ChallengeRecord>> {
  const all = await list('challenges');
  return new Map(all.flatMap(({ key, value }) => (readable(value) ? [[String(key), value]] : [])));
}

/** Counts a finished run of the challenge `key` and keeps the better attempt. Never throws. */
export async function recordAttempt(
  key: string,
  world: Readonly<World>,
): Promise<ChallengeRecord | undefined> {
  const o = evaluate(world);
  if (!o) return undefined;
  const now: Attempt = {
    won: world.status === 'won',
    progress: o.progress,
    score: world.stats.delivered,
    label: o.label,
  };
  try {
    const was = await getRecord(key);
    const r: ChallengeRecord = {
      v: 1,
      attempts: (was?.attempts ?? 0) + 1,
      best: was ? better(was.best, now) : now,
    };
    await put('challenges', r, key);
    return r;
  } catch (e) {
    console.warn("The challenge result couldn't be saved:", e);
    return undefined;
  }
}

const DAY_MS = 86_400_000;
/** The `n` UTC days up to and including `today`'s, oldest first. */
export const lastDays = (today: Date, n: number): string[] =>
  Array.from({ length: n }, (_, i) => dayKey(new Date(today.getTime() - (n - 1 - i) * DAY_MS)));

/**
 * Days in a row with the daily played to its end, back from today. Today not played yet doesn't break it: the
 * streak runs to yesterday until the day is over.
 */
export function streak(played: (key: string) => boolean, today: Date): number {
  let n = 0;
  let t = today.getTime();
  if (!played(dayKey(today))) t -= DAY_MS;
  while (played(dayKey(new Date(t)))) {
    n++;
    t -= DAY_MS;
  }
  return n;
}
