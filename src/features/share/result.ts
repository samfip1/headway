// Sharing a result (UI-018): a line of text and a seed link, which opens the same city on the same seed. A challenge
// is shared as its day or week instead (`?daily=2026-12-08`, `?weekly=2026-W50`, DAILY-003): its own rules and seed.
import { CITIES } from '@/content/cities';
import type { ChallengeKind } from '@/features/daily/generate';
import { dateOf } from '@/features/daily/seed';

/** "Linesmith · Verrow · 1,842 passengers · 9 weeks 3 days". `duration` is GameOver's formatDuration. */
export const shareText = (city: string, score: number, duration: string): string =>
  `Linesmith · ${city} · ${score.toLocaleString()} passenger${score === 1 ? '' : 's'} · ${duration}`;

/** `<this page>?city=verrow&seed=123` */
export function seedLink(cityId: string, seed: number, base = location.origin + location.pathname): string {
  return `${base}?${new URLSearchParams({ city: cityId, seed: String(seed >>> 0) })}`;
}

/** `<this page>?daily=2026-12-08` */
export const challengeLink = (kind: ChallengeKind, key: string, base = location.origin + location.pathname) =>
  `${base}?${new URLSearchParams({ [kind]: key })}`;

export interface SeedLink {
  city: string;
  seed: number;
}
export interface ChallengeLink {
  challenge: ChallengeKind;
  key: string;
}

/** A seed or challenge link in a query string: null when it isn't one (no `city`, `daily` or `weekly`), 'invalid'
 *  when it names no city, the seed isn't a u32, or the day or week isn't one. */
export function readSeedLink(search: string): SeedLink | ChallengeLink | 'invalid' | null {
  const q = new URLSearchParams(search);
  for (const kind of ['daily', 'weekly'] as const) {
    const key = q.get(kind);
    if (key !== null) return dateOf(kind, key) ? { challenge: kind, key } : 'invalid';
  }
  const city = q.get('city');
  if (city === null) return null;
  const seed = q.get('seed') ?? '';
  const n = Number(seed);
  const ok = Object.hasOwn(CITIES, city) && /^\d{1,10}$/.test(seed) && n <= 0xffffffff;
  return ok ? { city, seed: n } : 'invalid';
}

/** The share sheet where there is one (phones), the clipboard otherwise. 'cancelled' when the player closed the
 *  sheet, 'failed' when neither works (no clipboard permission, an insecure page). */
export async function share(
  text: string,
  url: string,
): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  if (navigator.share) {
    try {
      await navigator.share({ text, url });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
      // NotAllowedError and the like: fall through to the clipboard
    }
  }
  try {
    await navigator.clipboard.writeText(`${text}\n${url}`);
    return 'copied';
  } catch {
    return 'failed';
  }
}
