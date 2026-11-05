// Records (PERSIST-004, tech spec §11): best scores, lifetime totals and unlocked cities, one versioned record in
// localStorage, checked key by key on read like the settings. It's small and changes once a game, so every call
// reads it afresh: two tabs never write over each other's games, and nothing needs to listen for changes.
import { CITIES } from '@/content/cities';
import { TICKS_PER_WEEK } from '@/sim/clock';
import type { ModeId } from '@/sim/modes';
import type { CityConfig, World } from '@/sim/types';

export const KEY = 'hw.records.v1';

export interface Records {
  v: 1;
  /** The best score for each city and mode, keyed by `bestKey`; a custom map's under its map id (MODE-004). */
  best: Record<string, number>;
  played: number;
  delivered: number;
  /** The longest run in weeks, with the part of a week as a fraction. */
  longestWeeks: number;
  /** Cities opened by their `unlock` rule. Cities without one are open from the start and aren't listed. */
  unlocked: string[];
}

const empty = (): Records => ({ v: 1, best: {}, played: 0, delivered: 0, longestWeeks: 0, unlocked: [] });
const amount = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

export const bestKey = (cityId: string, mode: ModeId) => `${cityId}/${mode}`;

/** Stored JSON → records. A key that's missing or bad starts empty and unknown keys are dropped; never throws. */
export function parse(raw: string | null): Records {
  const out = empty();
  if (raw === null) return out;
  let d: unknown;
  try {
    d = JSON.parse(raw);
  } catch {
    d = undefined;
  }
  if (!isObject(d) || d.v !== 1) {
    console.warn(`Records in ${KEY} are unreadable; starting again.`);
    return out;
  }
  const bad: string[] = [];
  if (isObject(d.best))
    for (const [k, n] of Object.entries(d.best)) {
      if (amount(n)) out.best[k] = n;
      else bad.push(`best.${k}`);
    }
  else if ('best' in d) bad.push('best');
  for (const k of ['played', 'delivered', 'longestWeeks'] as const)
    if (amount(d[k])) out[k] = d[k];
    else if (k in d) bad.push(k);
  if (Array.isArray(d.unlocked)) out.unlocked = d.unlocked.filter((x): x is string => typeof x === 'string');
  else if ('unlocked' in d) bad.push('unlocked');
  if (bad.length) console.warn(`Ignoring bad records in ${KEY}: ${bad.join(', ')}`);
  return out;
}

export function get(): Records {
  try {
    return parse(globalThis.localStorage?.getItem(KEY) ?? null);
  } catch {
    return parse(null); // storage switched off: nothing to read, and the write below fails quietly too
  }
}

/** The cities whose unlock rule these records meet. */
export function opened(r: Records, cities: readonly CityConfig[] = Object.values(CITIES)): string[] {
  // A player's own map could be made easy, so its scores never open a city (MODE-004)
  const top = Math.max(0, ...Object.entries(r.best).flatMap(([k, n]) => (k.endsWith('/custom') ? [] : n)));
  return cities
    .filter(
      (c) => c.unlock && (c.unlock.kind === 'deliver' ? top >= c.unlock.n : r.longestWeeks >= c.unlock.weeks),
    )
    .map((c) => c.id);
}

export interface GameRecord {
  /** The score beat the best for this city and mode (the game-over screen's "New best"). */
  isNewBest: boolean;
  /** The best for this city and mode, this game included. */
  best: number;
  /** Cities this game opened. */
  unlocked: string[];
}

/** Counts a finished game: call it once, on `gameOver`. */
export function recordGame(
  world: Readonly<World>,
  mode: ModeId,
  cities: readonly CityConfig[] = Object.values(CITIES),
): GameRecord {
  const r = get();
  const score = world.stats.delivered;
  const key = bestKey(world.cityId, mode);
  const isNewBest = !world.rules.objective && score > (r.best[key] ?? 0); // a challenge isn't a Classic best
  if (isNewBest) r.best[key] = score;
  r.played += 1;
  r.delivered += score;
  if (mode !== 'custom') r.longestWeeks = Math.max(r.longestWeeks, world.tick / TICKS_PER_WEEK); // it opens cities too
  const unlocked = opened(r, cities).filter((id) => !r.unlocked.includes(id));
  r.unlocked.push(...unlocked);
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(r));
  } catch (e) {
    console.warn("Records couldn't be saved:", e);
  }
  return { isNewBest, best: r.best[key] ?? 0, unlocked };
}
