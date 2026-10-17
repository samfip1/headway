// Water-crossing costs for lines (LINE-002). Priced on the same octilinear path that is drawn and travelled,
// so the cost always matches what the player sees.
import { crossingsForPolyline } from './geometry';
import { linePath } from './line-geometry';
import type { Id, World } from './types';

/** Crossings used by a line with these stops (the closing segment counts for a loop). */
export function lineCrossings(w: World, stops: readonly Id[], loop: boolean): number {
  return crossingsForPolyline(linePath(w, stops, loop), w.city.water);
}
