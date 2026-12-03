// One-time hints (PULSE-005, tech spec §11): the ids of hints already seen, under hw.hints.v1. Settings › Gameplay
// › Reset hints clears them. Kept in memory too, so with storage switched off a hint still shows once a page load.
import { useSyncExternalStore } from 'react';

const KEY = 'hw.hints.v1';
let seen: Set<string> | undefined;
let version = 0;
const listeners = new Set<() => void>();

function load(): Set<string> {
  try {
    const d: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    const ids = (d as { v?: unknown; seen?: unknown } | null)?.seen;
    if ((d as { v?: unknown } | null)?.v === 1 && Array.isArray(ids)) return new Set(ids.map(String));
  } catch {
    // unreadable or no storage: nothing seen yet
  }
  return new Set();
}

function changed() {
  version++;
  for (const fn of listeners) fn();
}

export const hintSeen = (id: string): boolean => (seen ??= load()).has(id);

/** Re-renders the caller whenever a hint is marked seen or the hints are reset. */
export const useHints = (): number =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => version,
  );

export function markHintsSeen(ids: readonly string[]): void {
  seen ??= load();
  for (const id of ids) seen.add(id);
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: 1, seen: [...seen] }));
  } catch {
    // storage off: remembered for this page load
  }
  changed();
}

export function resetHints(): void {
  seen = new Set();
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing stored
  }
  changed();
}
