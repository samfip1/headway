// The challenge generator (DAILY-001). Pure: the same seed makes the same challenge on every device. It picks a city
// open to everyone, a template and the template's parameters, the daily from the easier half of each range and the
// weekly from the harder half.
import { CHALLENGES, type Params } from '@/content/challenges';
import { CITIES } from '@/content/cities';
import { rulesFor } from '@/sim/modes';
import { hashString, int, pick, seedStreams } from '@/sim/rng';
import type { ModeRules } from '@/sim/types';
import { dailySeed, dayKey, weeklySeed, weekKey } from './seed';

export type ChallengeKind = 'daily' | 'weekly';

export interface Challenge {
  kind: ChallengeKind;
  /** The game's seed: everyone playing it gets the same city and passengers. */
  seed: number;
  cityId: string;
  template: string;
  title: string;
  /** What to do, in a sentence. */
  text: string;
  params: Params;
  rules: ModeRules;
}

/** Cities everyone can play, by id, so adding one in the middle of the list changes nothing else's order. */
const open = () =>
  Object.values(CITIES)
    .filter((c) => !c.unlock)
    .sort((a, b) => (a.id < b.id ? -1 : 1));

export function makeChallenge(seed: number, kind: ChallengeKind): Challenge {
  const r = seedStreams(hashString(`challenge:${seed}`)).map;
  const city = pick(r, open());
  const t = pick(r, CHALLENGES);
  const params: Record<string, number> = {};
  for (const [k, { easy, hard, step }] of Object.entries(t.params)) {
    const n = Math.round(Math.abs(hard - easy) / step);
    const mid = Math.ceil(n / 2); // the daily takes steps 0 to mid − 1, the weekly mid to n
    const i = kind === 'daily' ? int(r, 0, mid - 1) : int(r, mid, n);
    params[k] = easy + Math.sign(hard - easy) * i * step;
  }
  return {
    kind,
    seed,
    cityId: city.id,
    template: t.id,
    title: t.title,
    text: t.describe(params, city),
    params,
    rules: rulesFor('classic', t.rules(params)),
  };
}

/** The challenge for the UTC day or ISO week holding `now`, with its key (`YYYY-MM-DD` or `YYYY-Www`). */
export const challengeFor = (kind: ChallengeKind, now: Date): Challenge & { key: string } =>
  kind === 'daily'
    ? { key: dayKey(now), ...makeChallenge(dailySeed(now), kind) }
    : { key: weekKey(now), ...makeChallenge(weeklySeed(now), kind) };
