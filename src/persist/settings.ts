// User settings (PERSIST-001; tech spec §11, design spec §9G): one versioned record in localStorage, checked
// key by key on read, and applied to the page as soon as it changes.
import { useSyncExternalStore } from 'react';

export const KEY = 'hw.settings.v1';
const WRITE_DELAY = 200; // ms: a dragged volume slider writes once, not every frame

const CHOICES = {
  reduceMotion: ['system', 'on', 'off'],
  theme: ['dusk', 'daylight', 'contrast'],
  quality: ['auto', 'high', 'battery'],
  speed: [1, 2, 4],
} as const;
type Choice<K extends keyof typeof CHOICES> = (typeof CHOICES)[K][number];

export interface Settings {
  v: 1;
  // Sound. Volumes run 0–1.
  master: number;
  music: number;
  effects: number;
  mute: boolean;
  // Motion. 'system' follows the OS setting live.
  reduceMotion: Choice<'reduceMotion'>;
  autoFit: boolean;
  nudge: boolean;
  // Display
  theme: Choice<'theme'>;
  quality: Choice<'quality'>;
  // Accessibility
  linePatterns: boolean;
  largeUi: boolean;
  cvdPalette: boolean;
  announce: boolean;
  // Gameplay
  speed: Choice<'speed'>;
  autoPause: boolean;
  autoPickUpgrade: boolean;
}

export const DEFAULTS: Readonly<Settings> = {
  v: 1,
  master: 0.8,
  music: 0.6,
  effects: 0.8,
  mute: false,
  reduceMotion: 'system',
  autoFit: true,
  nudge: true,
  theme: 'dusk',
  quality: 'auto',
  linePatterns: false,
  largeUi: false,
  cvdPalette: false,
  announce: true,
  speed: 1,
  autoPause: true,
  autoPickUpgrade: false,
};

/** First-run defaults: High contrast when the OS asks for more contrast. Reduced motion needs no seed: 'system'. */
const seeded = (): Settings => ({
  ...DEFAULTS,
  theme: globalThis.matchMedia?.('(prefers-contrast: more)').matches ? 'contrast' : DEFAULTS.theme,
});

function valid(k: keyof Settings, x: unknown): boolean {
  if (k in CHOICES) return (CHOICES[k as keyof typeof CHOICES] as readonly unknown[]).includes(x);
  if (typeof DEFAULTS[k] === 'number') return typeof x === 'number' && x >= 0 && x <= 1; // volumes
  return typeof x === typeof DEFAULTS[k];
}

/** Stored JSON → settings. Missing or bad keys take their default and unknown keys are dropped; never throws. */
export function parse(raw: string | null, base: Settings = seeded()): Settings {
  if (raw === null) return base;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    data = undefined;
  }
  if (typeof data !== 'object' || data === null || (data as { v?: unknown }).v !== 1) {
    console.warn(`Settings in ${KEY} are unreadable; using the defaults.`);
    return base;
  }
  const out: Record<string, unknown> = { ...base };
  const bad: string[] = [];
  for (const k of Object.keys(base) as (keyof Settings)[]) {
    if (!(k in data)) continue;
    const x = (data as Record<string, unknown>)[k];
    if (valid(k, x)) out[k] = x;
    else bad.push(k);
  }
  if (bad.length) console.warn(`Ignoring bad settings in ${KEY}: ${bad.join(', ')}`);
  return out as unknown as Settings;
}

let current: Settings | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let listening = false;
const listeners = new Set<() => void>();

function read(): string | null {
  try {
    return globalThis.localStorage?.getItem(KEY) ?? null;
  } catch {
    return null; // storage switched off: settings last for this tab only
  }
}

function flush() {
  if (timer === undefined) return;
  clearTimeout(timer);
  timer = undefined;
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(current));
  } catch (e) {
    console.warn("Settings couldn't be saved:", e);
  }
}

function attr(name: string, value: string | undefined) {
  const d = globalThis.document?.documentElement.dataset;
  if (!d || d[name] === value) return; // an unchanged write would still wake the canvas's theme observer
  if (value === undefined) delete d[name];
  else d[name] = value;
}

/** The page-level effects: theme, motion, UI scale. Volumes and quality are read by their owners. */
function apply(s: Settings) {
  attr('theme', s.theme);
  attr('motion', s.reduceMotion === 'system' ? undefined : s.reduceMotion === 'on' ? 'reduce' : 'full');
  attr('scale', s.largeUi ? 'large' : undefined);
}

function set(s: Settings) {
  current = s;
  apply(s);
  for (const fn of listeners) fn();
}

/** Reads storage and applies the result. Called once at startup; `get` calls it if nobody has. */
export function load(): Settings {
  set(parse(read()));
  if (!listening && typeof addEventListener === 'function') {
    listening = true;
    // Another tab changed them (a null key means its storage was cleared)
    addEventListener('storage', (e) => {
      if (e.key === KEY || e.key === null) set(parse(e.newValue));
    });
    addEventListener('pagehide', flush); // a reload inside the write delay still keeps the change
  }
  return current!;
}

export const get = (): Settings => current ?? load();

export function update(patch: Partial<Omit<Settings, 'v'>>) {
  set({ ...get(), ...patch });
  clearTimeout(timer);
  timer = setTimeout(flush, WRITE_DELAY);
}

/** Back to the first-run settings ("Reset to defaults"). */
export const reset = () => update(seeded());

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** What the map's lines show besides colour: patterns with either setting, and with colour-blind mode their numbers at
 *  every zoom (A11Y-002). For a renderer's view. */
export const lineAids = (s = get()) => ({ patterns: s.linePatterns || s.cvdPalette, numerals: s.cvdPalette });

/** One slice of the settings; re-renders only when that slice changes. Keep the selector's result a plain value. */
export const useSettings = <T>(pick: (s: Settings) => T): T =>
  useSyncExternalStore(subscribe, () => pick(get()));
