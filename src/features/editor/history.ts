// Undo and redo for the City Creator (CITY-001): whole snapshots of the draft. A draft is a few kilobytes and every
// edit makes a new one, sharing what it didn't change, so a hundred of them cost little and undo is a pointer move.

/** How many edits undo reaches back. */
export const UNDO_DEPTH = 100;

export interface History<T> {
  readonly past: readonly T[]; // oldest first
  readonly present: T;
  readonly future: readonly T[]; // next redo first
}

export const begin = <T>(present: T): History<T> => ({ past: [], present, future: [] });

/** A new present. What could be redone is gone (the branch is cut), and the oldest edit drops off past the depth. */
export function commit<T>(h: History<T>, next: T): History<T> {
  if (next === h.present) return h;
  return { past: [...h.past, h.present].slice(-UNDO_DEPTH), present: next, future: [] };
}

export function undo<T>(h: History<T>): History<T> {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), present: h.past.at(-1)!, future: [h.present, ...h.future] };
}

export function redo<T>(h: History<T>): History<T> {
  if (!h.future.length) return h;
  return { past: [...h.past, h.present], present: h.future[0]!, future: h.future.slice(1) };
}
