// The Continue slot (PERSIST-003, tech spec §11): the run in progress, as one SaveFile under saves/'continue'.
// IndexedDB copies the world when it is put, so the game can carry on at once. Safari drops any IndexedDB write made
// as the page unloads, so that one save also goes to localStorage, and the next load moves it across (D-94).
import { CITIES } from '@/content/cities';
import type { Game } from '@/engine/game';
import type { ChallengeKind } from '@/features/daily/generate';
import type { ModeId } from '@/sim/modes';
import { runEnded } from '@/sim/progression';
import type { World } from '@/sim/types';
import { del, get, put } from './idb';
import type { SaveStore } from './types';

declare const __APP_VERSION__: string; // package.json's version, set by vite.config.ts

const KEY = 'continue';
/** The save written as the page unloads, until the next load moves it into IndexedDB. */
export const UNLOAD_KEY = 'hw.continue.v1';

export interface SaveFile {
  v: 1;
  /** ms since 1970 */
  savedAt: number;
  world: World;
  log: Game['log'];
  appVersion: string;
  /** The run's mode, for its records and HUD (MODE-002); saves from before it are Classic. */
  mode?: ModeId;
  /** The challenge the run is an attempt at, so its result goes to the right day (DAILY-003). */
  challenge?: RunChallenge;
}
export interface RunChallenge {
  kind: ChallengeKind;
  key: string;
}

/** Saves the run, or clears the slot once it's over: a finished game can't be continued. */
export function save(
  game: Pick<Game, 'world' | 'log'>,
  mode: ModeId = 'classic',
  challenge?: RunChallenge,
): Promise<unknown> {
  if (runEnded(game.world)) return discard();
  return put('saves', fileOf(game, mode, challenge), KEY).catch((e: unknown) =>
    console.warn("The game couldn't be saved:", e),
  );
}

/** `save` for the moment the page unloads: also written at once to localStorage, which survives it everywhere. */
export function saveNow(
  game: Pick<Game, 'world' | 'log'>,
  mode: ModeId = 'classic',
  challenge?: RunChallenge,
): void {
  void save(game, mode, challenge);
  if (runEnded(game.world)) return;
  try {
    local()?.setItem(UNLOAD_KEY, JSON.stringify(fileOf(game, mode, challenge))); // the world is plain JSON (tech spec §3)
  } catch (e) {
    console.warn("The game couldn't be saved:", e); // full, or switched off: the last IndexedDB save stands
  }
}

const fileOf = (game: Pick<Game, 'world' | 'log'>, mode: ModeId, challenge?: RunChallenge): SaveFile => ({
  v: 1,
  mode,
  ...(challenge && { challenge }),
  savedAt: Date.now(),
  world: game.world as World,
  log: game.log,
  appVersion: __APP_VERSION__,
});

/** A save this build can continue. Anything else in the slot is from an older format, or isn't a save at all. */
function readable(x: unknown): x is SaveFile {
  const s = x as Partial<SaveFile> | null;
  return (
    s?.v === 1 &&
    s.world?.v === 1 &&
    (!!CITIES[s.world.cityId] || s.mode === 'custom') && // a custom map's world carries the map (MODE-004)
    typeof s.world.tick === 'number' &&
    Array.isArray(s.log)
  );
}

/** localStorage, or nothing where it's switched off (it throws then). */
function local(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** The saved run; 'old' when the slot holds something this build can't read; null when it's empty. Never throws. */
export async function load(): Promise<SaveFile | 'old' | null> {
  try {
    const x = await get('saves', KEY);
    const raw = local()?.getItem(UNLOAD_KEY);
    if (raw != null) {
      let kept: unknown;
      try {
        kept = JSON.parse(raw);
      } catch {
        kept = null;
      }
      // The unload save is usually the newer one. It goes once it's in IndexedDB, or if it's older or unreadable.
      if (readable(kept) && (!readable(x) || kept.savedAt >= x.savedAt)) {
        await put('saves', kept, KEY);
        local()?.removeItem(UNLOAD_KEY);
        return kept;
      }
      local()?.removeItem(UNLOAD_KEY);
    }
    return x === undefined ? null : readable(x) ? x : 'old';
  } catch (e) {
    console.warn("The saved game couldn't be read:", e);
    return null;
  }
}

export function discard(): Promise<void> {
  local()?.removeItem(UNLOAD_KEY);
  return del('saves', KEY);
}

/** The Continue slot as the screens use it (PERSIST-005). */
export const saves: SaveStore = { load, save, saveNow, discard };
