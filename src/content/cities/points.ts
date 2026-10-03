import type { Vec } from '@/sim/types';

/** `[x0, y0, x1, y1, …]` as points: keeps hand-authored outlines compact. */
export const pts = (xy: number[]): Vec[] =>
  Array.from({ length: xy.length / 2 }, (_, i) => ({ x: xy[2 * i]!, y: xy[2 * i + 1]! }));

/** An axis-aligned rectangle as a polygon. */
export const rect = (x0: number, y0: number, x1: number, y1: number): Vec[] =>
  pts([x0, y0, x1, y0, x1, y1, x0, y1]);
