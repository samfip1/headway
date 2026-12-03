// The map library over IndexedDB's in-memory stand-in, and the scratch slot over a stand-in localStorage. The real
// stores are e2e/editor.spec.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CITIES } from '@/content/cities';
import { blankDraft, copyOf } from '@/features/editor/state';
import { clear, put } from './idb';
import { maps, scratch } from './maps';
import type { CustomCity } from './types';

const stored = (name: string, updated: number): CustomCity => ({
  v: 1,
  config: { ...copyOf(CITIES.verrow!), name },
  meta: { created: 1, updated, thumbnail: 'data:image/webp;base64,' },
});

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const m = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await clear('maps');
});

describe('maps', () => {
  it('keeps each map under its id, most recently changed first, and deletes', async () => {
    const [a, b, c] = [stored('A', 10), stored('B', 30), stored('C', 20)];
    for (const m of [a, b, c]) await maps.put(m);
    expect((await maps.list()).map((m) => m.config.name)).toEqual(['B', 'C', 'A']);
    expect(await maps.get(a.config.id)).toEqual(a);
    await maps.put({ ...a, meta: { ...a.meta, updated: 40 } }); // saved again: same entry
    expect((await maps.list()).map((m) => m.config.name)).toEqual(['A', 'B', 'C']);
    await maps.delete(b.config.id);
    expect(await maps.get(b.config.id)).toBeUndefined();
    expect(await maps.list()).toHaveLength(2);
  });

  it('skips anything under the key that isn’t a map this build can open', async () => {
    await maps.put(stored('Good', 1));
    await put('maps', { v: 2, config: {}, meta: {} }, 'future');
    await put('maps', { ...stored('Bad', 2), config: { ...blankDraft(), maxLines: 99 } }, 'bad');
    expect((await maps.list()).map((m) => m.config.name)).toEqual(['Good']);
    expect(await maps.get('bad')).toBeUndefined();
  });
});

describe('scratch', () => {
  it('gives back the draft, even with a station the game wouldn’t place, until cleared', () => {
    expect(scratch.get()).toBeNull();
    const draft = { ...blankDraft(), stations: [{ pos: { x: 5, y: 5 }, symbol: 'res' as const, week: 1 }] };
    scratch.put(draft);
    expect(scratch.get()?.draft).toEqual(draft);
    scratch.clear();
    expect(scratch.get()).toBeNull();
  });

  it('ignores a slot that is broken or isn’t a draft', () => {
    localStorage.setItem('hw.editor.scratch.v1', '{not json');
    expect(scratch.get()).toBeNull();
    localStorage.setItem('hw.editor.scratch.v1', JSON.stringify({ at: 1, draft: { name: 'x' } }));
    expect(scratch.get()).toBeNull();
  });
});
