// The replay library (REPLAY-006, tech spec §11): each finished run's ReplayFile in IndexedDB, plus imported ones.
// It keeps the newest 20 and any starred one older than that. Keys count up, so key order is save order (D-87).
import { readReplay, type ReplayFile } from '@/features/replay/format';
import { del, type Entry, get, list, put } from './idb';
import type { ReplayStore } from './types';

export const KEEP = 20;

export interface StoredReplay {
  replay: ReplayFile;
  starred: boolean;
}

/** Adds a replay and prunes the rest; resolves to its key, or null if it couldn't be stored. Never rejects. */
export async function addReplay(replay: ReplayFile): Promise<IDBValidKey | null> {
  try {
    const key = await put('replays', { replay, starred: false } satisfies StoredReplay);
    const old = (await listReplays()).slice(KEEP).filter((e) => !e.value.starred);
    await Promise.all(old.map((e) => del('replays', e.key)));
    return key;
  } catch (e) {
    console.warn("The replay couldn't be saved:", e);
    return null;
  }
}

/** Every stored replay, newest first. Anything an older build left that isn't a version-1 replay is skipped. */
export async function listReplays(): Promise<Entry<StoredReplay>[]> {
  return (await list<StoredReplay>('replays', { reverse: true })).filter(
    (e) => e.value?.replay?.v === 1 && typeof e.value.starred === 'boolean',
  );
}

export const starReplay = (key: IDBValidKey, entry: StoredReplay, starred: boolean) =>
  put('replays', { ...entry, starred } satisfies StoredReplay, key);

export const deleteReplay = (key: IDBValidKey) => del('replays', key);

/** One stored replay, unless what's under the key isn't a version-1 replay. */
export async function getReplay(key: IDBValidKey): Promise<StoredReplay | undefined> {
  const s = await get<StoredReplay>('replays', key);
  return s?.replay?.v === 1 ? s : undefined;
}

/** Stores an uploaded `.headway` file once it decodes (REPLAY-001); otherwise every reason it doesn't. */
export async function importReplay(file: Blob): Promise<{ ok: true } | { ok: false; errors: string[] }> {
  const d = await readReplay(file);
  if (!d.ok) return d;
  return (await addReplay(d.replay)) === null
    ? { ok: false, errors: ["it couldn't be stored in this browser"] }
    : { ok: true };
}

/** The library as the screens use it (PERSIST-005). */
export const replays: ReplayStore = {
  add: addReplay,
  list: listReplays,
  get: getReplay,
  star: starReplay,
  delete: deleteReplay,
  import: importReplay,
};
