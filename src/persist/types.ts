// What the game needs from each store (PERSIST-005, tech spec §19). Screens use `saves`, `replays` and, from CITY-006,
// `maps` through these interfaces only. Today IndexedDB stands behind each one (idb.ts). A cloud save or a server
// library can replace one by providing the same methods, and no screen changes. docs/backend-contract.md has the
// server side of a leaderboard.
import type { Game } from '@/engine/game';
import type { ReplayFile } from '@/features/replay/format';
import type { ModeId } from '@/sim/modes';
import type { CityConfig } from '@/sim/types';
import type { Entry } from './idb';
import type { StoredReplay } from './replays';
import type { RunChallenge, SaveFile } from './saves';

export type { Entry };
export type Key = IDBValidKey;

/** The Continue slot: the run in progress (PERSIST-003). */
export interface SaveStore {
  /** The saved run; 'old' when the slot holds something this build can't read; null when it's empty. Never throws. */
  load(): Promise<SaveFile | 'old' | null>;
  /** Saves the run, or clears the slot once it's over. */
  save(game: Pick<Game, 'world' | 'log'>, mode?: ModeId, challenge?: RunChallenge): Promise<unknown>;
  /** `save` as the page unloads: it has to land before the page goes, so it can't wait for a promise. */
  saveNow(game: Pick<Game, 'world' | 'log'>, mode?: ModeId, challenge?: RunChallenge): void;
  discard(): Promise<void>;
}

/** The replay library (REPLAY-006): finished runs, newest first. */
export interface ReplayStore {
  /** Resolves to its key, or null if it couldn't be stored. Never rejects. */
  add(replay: ReplayFile): Promise<Key | null>;
  list(): Promise<Entry<StoredReplay>[]>;
  /** One replay, or undefined when there's none this build can read under that key. */
  get(key: Key): Promise<StoredReplay | undefined>;
  star(key: Key, entry: StoredReplay, starred: boolean): Promise<unknown>;
  delete(key: Key): Promise<void>;
  import(file: Blob): Promise<{ ok: true } | { ok: false; errors: string[] }>;
}

/** A map made in the City Creator (CITY-006), stored under its config's id. */
export interface CustomCity {
  v: 1;
  config: CityConfig;
  meta: {
    /** ms since 1970 */
    created: number;
    updated: number;
    /** A 320 × 200 picture of the map, as a data URL. */
    thumbnail: string;
  };
}

/** The player's own maps (CITY-006). */
export interface MapStore {
  /** Every map this build can read, most recently changed first. */
  list(): Promise<CustomCity[]>;
  get(id: string): Promise<CustomCity | undefined>;
  put(map: CustomCity): Promise<void>;
  delete(id: string): Promise<void>;
}
