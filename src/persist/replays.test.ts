// The replay library over IndexedDB's in-memory stand-in (Node has no IndexedDB). The real store is e2e/replays.spec.ts.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CITIES } from '@/content/cities';
import { encodeReplay, replayOf, type ReplayFile } from '@/features/replay/format';
import { playUntil } from '@/sim/bot';
import { TICKS_PER_WEEK } from '@/sim/clock';
import { rulesFor } from '@/sim/modes';
import type { Command } from '@/sim/types';
import { createWorld } from '@/sim/world';
import { clear, put } from './idb';
import { addReplay, deleteReplay, importReplay, KEEP, listReplays, starReplay } from './replays';

const world = createWorld(1, CITIES.verrow!, rulesFor('classic'));
const log: { tick: number; cmd: Command }[] = [];
playUntil(world, 40 * TICKS_PER_WEEK, log);
const REAL = replayOf({ world, log }, 1_765_000_000_000)!;
/** Told apart by createdAt. */
const file = (n: number): ReplayFile => ({ ...REAL, createdAt: n });
const times = async () => (await listReplays()).map((e) => e.value.replay.createdAt);

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => clear('replays'));

it('keeps the newest 20, newest first', async () => {
  for (let n = 1; n <= KEEP + 3; n++) await addReplay(file(n));
  const kept = await times();
  expect(kept).toHaveLength(KEEP);
  expect(kept[0]).toBe(KEEP + 3);
  expect(kept.at(-1)).toBe(4);
});

it('a starred replay outlives pruning; unstarred, the next save prunes it', async () => {
  await addReplay(file(1));
  const [first] = await listReplays();
  await starReplay(first!.key, first!.value, true);
  for (let n = 2; n <= KEEP + 5; n++) await addReplay(file(n));
  expect(await times()).toContain(1);
  expect(await times()).toHaveLength(KEEP + 1);

  const starred = (await listReplays()).find((e) => e.value.replay.createdAt === 1)!;
  await starReplay(starred.key, starred.value, false);
  await addReplay(file(99));
  expect(await times()).not.toContain(1);
});

it('deletes one', async () => {
  await addReplay(file(1));
  await addReplay(file(2));
  await deleteReplay((await listReplays())[0]!.key);
  expect(await times()).toEqual([1]);
});

it('skips what an older build left in the store', async () => {
  await put('replays', { replay: { v: 0 } });
  await put('replays', 'junk');
  await addReplay(file(1));
  expect(await times()).toEqual([1]);
});

it('imports a .headway file, and refuses one that is not a replay', async () => {
  expect(await importReplay(new Blob([encodeReplay(REAL)]))).toEqual({ ok: true });
  expect((await listReplays())[0]!.value.replay).toEqual(REAL);
  const bad = await importReplay(new Blob(['{"v":1}']));
  expect(bad.ok).toBe(false);
  expect(await listReplays()).toHaveLength(1);
});
