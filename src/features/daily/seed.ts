// Daily and weekly seeds (DAILY-001). Both come from the UTC date, so everyone has the same challenge at the same
// moment, wherever they are.
import { hashString } from '@/sim/rng';

/** The UTC day, `YYYY-MM-DD`. */
export const dayKey = (d: Date): string => d.toISOString().slice(0, 10);

/** The ISO 8601 week of the UTC day, `YYYY-Www`: weeks start on Monday, and week 1 holds the year's first Thursday. */
export function weekKey(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7)); // that week's Thursday is in the week's year
  const year = t.getUTCFullYear();
  const week = Math.ceil(((t.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

export const dailySeed = (d: Date): number => hashString(`daily:${dayKey(d)}`);
export const weeklySeed = (d: Date): number => hashString(`weekly:${weekKey(d)}`);

/** A day inside the challenge `key` names (`YYYY-MM-DD`, or `YYYY-Www` for a week), at noon UTC; null if it isn't one. */
export function dateOf(kind: 'daily' | 'weekly', key: string): Date | null {
  let d: Date;
  if (kind === 'daily') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
    d = new Date(`${key}T12:00:00Z`);
  } else {
    const m = /^(\d{4})-W(\d{2})$/.exec(key);
    if (!m) return null;
    const jan4 = Date.UTC(Number(m[1]), 0, 4, 12); // 4 January is always in week 1
    const monday = jan4 - ((new Date(jan4).getUTCDay() || 7) - 1) * 86_400_000;
    d = new Date(monday + (Number(m[2]) - 1) * 7 * 86_400_000);
  }
  // A key that rolls over (30 February, week 53 of a 52-week year) names some other day or week
  return !Number.isNaN(d.getTime()) && (kind === 'daily' ? dayKey(d) : weekKey(d)) === key ? d : null;
}
