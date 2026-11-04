import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULTS, KEY } from './settings';

// A fresh module per test (its state is module-level), over an in-memory localStorage.
let store: Map<string, string>;
let on: Record<string, (e: { key: string | null; newValue: string | null }) => void>;
const fresh = async () => {
  vi.resetModules();
  return import('./settings');
};
const saved = () => JSON.parse(store.get(KEY)!);

beforeEach(() => {
  store = new Map();
  on = {};
  vi.useFakeTimers();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
  vi.stubGlobal('addEventListener', (type: string, fn: (typeof on)[string]) => (on[type] = fn));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('parse', () => {
  it('falls back to the defaults on corrupt JSON, with a warning', async () => {
    const { parse } = await fresh();
    expect(parse('{"v":1,"theme":')).toEqual(DEFAULTS);
    expect(console.warn).toHaveBeenCalledOnce();
  });

  it('discards a record with no or another version', async () => {
    const { parse } = await fresh();
    expect(parse('{"theme":"daylight"}')).toEqual(DEFAULTS);
    expect(parse('{"v":2,"theme":"daylight"}')).toEqual(DEFAULTS);
    expect(parse('[1,2]')).toEqual(DEFAULTS);
    expect(parse('null')).toEqual(DEFAULTS);
  });

  it('merges a partial record onto the defaults', async () => {
    const { parse } = await fresh();
    expect(parse('{"v":1,"theme":"daylight","music":0.25}')).toEqual({
      ...DEFAULTS,
      theme: 'daylight',
      music: 0.25,
    });
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('drops unknown keys and keeps the default for each bad value', async () => {
    const { parse } = await fresh();
    const s = parse(
      JSON.stringify({
        v: 1,
        colour: 'red',
        theme: 'neon',
        master: 7,
        mute: 'yes',
        speed: 3,
        quality: 'battery',
      }),
    );
    expect(s).toEqual({ ...DEFAULTS, quality: 'battery' });
    expect(s).not.toHaveProperty('colour');
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('master, mute, theme, speed'));
  });

  it('seeds High contrast on first run when the OS asks for more contrast', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(prefers-contrast: more)' }));
    const { load } = await fresh();
    expect(load().theme).toBe('contrast');
    store.set(KEY, JSON.stringify({ v: 1, theme: 'daylight' })); // a saved choice wins over the seed
    expect(load().theme).toBe('daylight');
  });
});

describe('store', () => {
  it('persists an update after the write delay, as one write', async () => {
    const { get, update, load } = await fresh();
    update({ master: 0.3 });
    update({ master: 0.4, theme: 'daylight' });
    expect(get()).toMatchObject({ master: 0.4, theme: 'daylight' });
    expect(store.has(KEY)).toBe(false);
    vi.advanceTimersByTime(200);
    expect(saved()).toEqual({ ...DEFAULTS, master: 0.4, theme: 'daylight' });
    expect(load()).toEqual({ ...DEFAULTS, master: 0.4, theme: 'daylight' }); // what a reload reads
  });

  it('writes a pending change at once when the page is hidden', async () => {
    const { update } = await fresh();
    update({ mute: true });
    on.pagehide!({ key: null, newValue: null });
    expect(saved().mute).toBe(true);
  });

  it('tells subscribers, and picks up a change made in another tab', async () => {
    const { get, load, subscribe, update } = await fresh();
    load(); // as main.tsx does at startup
    const seen = vi.fn();
    const stop = subscribe(seen);
    update({ speed: 2 });
    expect(seen).toHaveBeenCalledTimes(1);
    on.storage!({ key: KEY, newValue: JSON.stringify({ v: 1, speed: 4 }) });
    expect(get().speed).toBe(4);
    on.storage!({ key: 'something.else', newValue: '{}' });
    expect(seen).toHaveBeenCalledTimes(2);
    stop();
    update({ speed: 1 });
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it('keeps working when storage throws', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    });
    const { get, update } = await fresh();
    expect(get()).toEqual(DEFAULTS);
    update({ largeUi: true });
    vi.advanceTimersByTime(200);
    expect(get().largeUi).toBe(true);
  });
});

describe('page effects', () => {
  it('sets theme, motion and scale on <html>', async () => {
    const dataset: Record<string, string> = {};
    vi.stubGlobal('document', { documentElement: { dataset } });
    const { load, update } = await fresh();
    load();
    expect(dataset).toEqual({ theme: 'dusk' }); // 'system' motion leaves the OS in charge
    update({ theme: 'contrast', reduceMotion: 'on', largeUi: true });
    expect(dataset).toEqual({ theme: 'contrast', motion: 'reduce', scale: 'large' });
    update({ reduceMotion: 'off', largeUi: false });
    expect(dataset).toEqual({ theme: 'contrast', motion: 'full' });
  });
});
