// The Continue slot over IndexedDB's in-memory stand-in (Node has no IndexedDB) and an in-memory localStorage.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CITIES } from '@/content/cities';
import { rulesFor } from '@/sim/modes';
import type { World } from '@/sim/types';
import { createWorld } from '@/sim/world';
import { put } from './idb';
import { discard, load, save, saveNow, UNLOAD_KEY } from './saves';

const run = (tick: number, status: World['status'] = 'running') => {
  const world = createWorld(1, CITIES.verrow!, rulesFor('classic'));
  Object.assign(world, { tick, status });
  return { world, log: [] };
};
const tickOf = async () => ((await load()) as { world: World }).world.tick;

let store: Map<string, string>;
beforeEach(() => {
  store = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => {
  await discard();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('saves and loads a run; an empty slot is null', async () => {
  expect(await load()).toBeNull();
  await save(run(100));
  expect(await tickOf()).toBe(100);
});

it('the save made as the page unloaded wins when newer, and moves into IndexedDB', async () => {
  vi.useFakeTimers({ now: 1000 });
  await save(run(100));
  vi.setSystemTime(2000);
  saveNow(run(200));
  expect(await tickOf()).toBe(200);
  expect(store.has(UNLOAD_KEY)).toBe(false);
  expect(await tickOf()).toBe(200); // now from IndexedDB
});

it('an older unload save loses to IndexedDB, and is dropped', async () => {
  vi.useFakeTimers({ now: 1000 });
  saveNow(run(100));
  vi.setSystemTime(2000);
  await save(run(200));
  expect(await tickOf()).toBe(200);
  expect(store.has(UNLOAD_KEY)).toBe(false);
});

it("anything this build can't read is 'old'; a broken unload save is ignored", async () => {
  await put('saves', { v: 1, week: 2 }, 'continue');
  store.set(UNLOAD_KEY, '{"v":1,');
  expect(await load()).toBe('old');
  expect(store.has(UNLOAD_KEY)).toBe(false);
});

it('a finished game clears the slot instead of saving', async () => {
  saveNow(run(100));
  await save(run(100));
  await save(run(300, 'over'));
  saveNow(run(300, 'over'));
  expect(await load()).toBeNull();
});
