// The player's own maps (CITY-006, tech spec §11): each a CustomCity in IndexedDB `maps` under its id, most recently
// changed first. Plus a scratch copy of the map being edited, for after a crash. It goes to localStorage because it is
// written as the page goes, when only a synchronous write is sure to land (D-94).
import { validateCity } from '@/sim/city';
import type { CityConfig } from '@/sim/types';
import { del, get, list, put } from './idb';
import type { CustomCity, MapStore } from './types';

/** A stored map this build can open, rebuilt by the validator; anything else under the key is skipped. */
function readable(x: unknown): CustomCity | undefined {
  const m = x as Partial<CustomCity> | null;
  const meta = m?.meta;
  if (m?.v !== 1 || typeof meta?.created !== 'number' || typeof meta.updated !== 'number') return undefined;
  if (typeof meta.thumbnail !== 'string') return undefined;
  const r = validateCity(m.config, 'lenient');
  return r.ok ? { v: 1, config: r.city, meta: { ...meta } } : undefined;
}

export const maps: MapStore = {
  async list() {
    const all = (await list('maps')).flatMap((e) => readable(e.value) ?? []);
    return all.sort((a, b) => b.meta.updated - a.meta.updated);
  },
  get: async (id) => readable(await get('maps', id)),
  put: async (map) => void (await put('maps', map, map.config.id)),
  delete: (id) => del('maps', id),
};

const SCRATCH = 'hw.editor.scratch.v1';

/** The map being edited, as it was when last written: at most 30 s behind, or as the page went. */
export interface Scratch {
  draft: CityConfig;
  /** ms since 1970 */
  at: number;
}

const local = (): Storage | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // switched off: no recovery, and nothing else lost
  }
};

export const scratch = {
  /** The draft to offer back, or null. A draft may have a station the game wouldn't place (the editor marks it,
   *  D-144), so that is the one thing the validator may find wrong with it. */
  get(): Scratch | null {
    try {
      const s = JSON.parse(local()?.getItem(SCRATCH) ?? 'null') as Partial<Scratch> | null;
      if (typeof s?.at !== 'number') return null;
      const r = validateCity(s.draft, 'lenient');
      if (r.ok) return { draft: r.city, at: s.at };
      return r.errors.every((e) => /^stations\[\d+\]\.pos$/.test(e.path))
        ? { draft: s.draft as CityConfig, at: s.at }
        : null;
    } catch {
      return null;
    }
  },
  put(draft: CityConfig): void {
    try {
      local()?.setItem(SCRATCH, JSON.stringify({ draft, at: Date.now() } satisfies Scratch));
    } catch (e) {
      console.warn("The map couldn't be kept for recovery:", e);
    }
  },
  clear(): void {
    local()?.removeItem(SCRATCH);
  },
};
