// Station queues and capacity (PASS-003, FR-PAX-05). Queues are plain arrays, first in first out; these helpers
// change them in place and allocate nothing themselves.
import { INTERCHANGE_CAPACITY, STATION_CAPACITY } from '@/content/balance';
import type { Station } from './types';

export const capacityOf = (s: Station): number => (s.interchange ? INTERCHANGE_CAPACITY : STATION_CAPACITY);

/** How many passengers are waiting beyond capacity (what crowding reacts to). */
export const overflow = (s: Station): number => Math.max(0, s.waiting.length - capacityOf(s));

function reverse<T>(a: T[], lo: number, hi: number): void {
  for (hi--; lo < hi; lo++, hi--) [a[lo], a[hi]] = [a[hi]!, a[lo]!];
}

/**
 * Move up to `limit` items that pass `test`, in order, out of `from`, closing the gaps in place. They go to the
 * end of `to`, or with `front` to its start (still in order); with `to` null they are dropped. Returns how many.
 */
export function moveWhere<T>(
  from: T[],
  to: T[] | null,
  test: (x: T) => boolean,
  limit = Infinity,
  front = false,
): number {
  let moved = 0;
  let keep = 0;
  for (let i = 0; i < from.length; i++) {
    const x = from[i]!;
    if (moved < limit && test(x)) {
      moved++;
      to?.push(x);
    } else from[keep++] = x;
  }
  from.length = keep;
  if (front && to && moved) {
    // [old…, new…] → [new…, old…] by three reversals: no scratch array
    reverse(to, 0, to.length);
    reverse(to, 0, moved);
    reverse(to, moved, to.length);
  }
  return moved;
}
