// Octilinear line geometry and parallel corridors (LINE-003, tech spec §7.4). Trains run on it, so it lives in the
// sim: only + − × ÷ and sqrt. Derived data, cached per world object and rebuilt when netVersion changes.
import { CORRIDOR_OFFSET } from '@/content/balance';
import type { Id, Line, Vec, World } from './types';

export interface LineGeometry {
  pts: Float64Array; // polyline vertices x0, y0, x1, y1, …
  cum: Float64Array; // distance along the line at each vertex
  stopAt: number[]; // distance along the line at stop i
}

const sgn = (v: number) => (v > 0 ? 1 : v < 0 ? -1 : 0);

/**
 * a → b as one straight leg, or two legs with one 45° bend. Of the two bends (diagonal first or straight first),
 * pick the one whose first leg turns least from `prev`, the unit direction the line arrived with; ties and the
 * first segment go diagonal first. LINE-002 prices crossings on this same path.
 */
export function octilinearPath(a: Vec, b: Vec, prev: Vec | null): Vec[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  if (adx === 0 || ady === 0 || adx === ady) return [a, b];
  const m = Math.min(adx, ady);
  const sx = sgn(dx);
  const sy = sgn(dy);
  const diagonalFirst = { x: a.x + sx * m, y: a.y + sy * m };
  if (!prev) return [a, diagonalFirst, b];
  const diagTurn = (prev.x * sx + prev.y * sy) / Math.SQRT2; // cosine of the turn onto the diagonal
  const straightTurn = adx > ady ? prev.x * sx : prev.y * sy; // … onto the horizontal or vertical leg
  return straightTurn > diagTurn ? [a, { x: b.x - sx * m, y: b.y - sy * m }, b] : [a, diagonalFirst, b];
}

function unit(from: Vec, to: Vec): Vec {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.sqrt(dx * dx + dy * dy);
  return len === 0 ? { x: 0, y: 0 } : { x: dx / len, y: dy / len };
}

/** Station-to-station segments of a line, the closing one included for a loop. */
function segments(line: Pick<Line, 'stops' | 'loop'>): [Id, Id][] {
  const out: [Id, Id][] = [];
  const n = line.stops.length;
  for (let i = 0; i < n - (line.loop ? 0 : 1); i++) out.push([line.stops[i]!, line.stops[(i + 1) % n]!]);
  return out;
}

/** The centre line through the stops, without corridor offsets: what crossings are priced on. */
export function linePath(w: World, stops: readonly Id[], loop: boolean): Vec[] {
  const pos = new Map(w.stations.map((s) => [s.id, s.pos]));
  const pts: Vec[] = [];
  let prev: Vec | null = null;
  for (const [a, b] of segments({ stops: stops as Id[], loop })) {
    const path = octilinearPath(pos.get(a)!, pos.get(b)!, prev);
    pts.push(...(pts.length ? path.slice(1) : path));
    prev = unit(path[path.length - 2]!, path[path.length - 1]!);
  }
  return pts;
}

const cache = new WeakMap<World, { version: number; lines: Map<Id, LineGeometry> }>();

/** Drawable, traversable geometry for a line, or undefined if there is no such line. Cached until netVersion changes. */
export function legsFor(w: World, lineId: Id): LineGeometry | undefined {
  let c = cache.get(w);
  if (!c || c.version !== w.netVersion) {
    c = { version: w.netVersion, lines: build(w) };
    cache.set(w, c);
  }
  return c.lines.get(lineId);
}

// ponytail: only lines sharing the same station pair are offset (tech spec §7.4); legs of different pairs that
// overlap may touch. Add bundle-aware routing if that proves confusing.
function build(w: World): Map<Id, LineGeometry> {
  const pos = new Map(w.stations.map((s) => [s.id, s.pos]));
  const pairKey = (a: Id, b: Id) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  const sharing = new Map<string, Line[]>(); // station pair → lines using it, by slot
  for (const line of w.lines) {
    for (const [a, b] of segments(line)) {
      const k = pairKey(a, b);
      const list = sharing.get(k) ?? [];
      if (!list.includes(line)) list.push(line);
      sharing.set(k, list);
    }
  }
  for (const list of sharing.values()) list.sort((p, q) => p.slot - q.slot);

  const out = new Map<Id, LineGeometry>();
  for (const line of w.lines) {
    const xy: number[] = [];
    const stopAt = [0];
    const cum = [0];
    const add = (p: Vec) => {
      const n = xy.length;
      if (n && xy[n - 2] === p.x && xy[n - 1] === p.y) return;
      if (n) {
        const dx = p.x - xy[n - 2]!;
        const dy = p.y - xy[n - 1]!;
        cum.push(cum[cum.length - 1]! + Math.sqrt(dx * dx + dy * dy));
      }
      xy.push(p.x, p.y);
    };
    let prev: Vec | null = null;
    for (const [a, b] of segments(line)) {
      const pa = pos.get(a)!;
      const pb = pos.get(b)!;
      const path = octilinearPath(pa, pb, prev);
      prev = unit(path[path.length - 2]!, path[path.length - 1]!);
      const lines = sharing.get(pairKey(a, b))!;
      const off = (lines.indexOf(line) - (lines.length - 1) / 2) * CORRIDOR_OFFSET;
      // Offset along the normal of the pair taken in id order, so every line sharing it agrees on the sides.
      const n = a < b ? unit(pa, pb) : unit(pb, pa);
      for (const p of path) add({ x: p.x - n.y * off, y: p.y + n.x * off });
      stopAt.push(cum[cum.length - 1]!);
    }
    if (line.loop) stopAt.pop(); // the closing segment ends back at stop 0
    out.set(line.id, { pts: Float64Array.from(xy), cum: Float64Array.from(cum), stopAt });
  }
  return out;
}
