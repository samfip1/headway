// Crossing skins (CANVAS-006, design spec §8), and the polyline helpers the line layer shares with them. A line's
// wet spans are where its centre runs over water, as distances along it. A bridge city draws two hairline rails
// along each; a tunnel city stops the line at each shore, draws it dashed and faint under the water, and puts a
// portal tick across it at each shore. All of it is geometry, built once per netVersion: clipping to the water
// cost a full-screen mask per pass, which is most of a 1.5 ms frame budget on a CPU-rasterised canvas.
import { waterSpans } from '@/sim/geometry';
import type { CityConfig } from '@/sim/types';

type Water = CityConfig['water'];
export type Span = [from: number, to: number];
type Poly = ArrayLike<number>;
const EPS = 1e-6;
/** Bridge rails: how far out from the line's edge. Portal ticks: how far past the line's edge they reach. */
const RAIL_GAP = 3;
const PORTAL_REACH = 4;

/** Flat x, y polylines as one path, a subpath each. */
export function pathOf(...polys: Poly[]): Path2D {
  const p = new Path2D();
  for (const xy of polys) {
    p.moveTo(xy[0]!, xy[1]!);
    for (let i = 2; i < xy.length; i += 2) p.lineTo(xy[i]!, xy[i + 1]!);
  }
  return p;
}

/** The part of a polyline from distance `d0` to `d1` along it (`cum` holds the distance at each vertex). */
export function slice(xy: Poly, cum: Poly, d0: number, d1: number): number[] {
  const out: number[] = [];
  const at = (i: number, d: number) => {
    const t = (d - cum[i - 1]!) / (cum[i]! - cum[i - 1]!);
    if (t >= 1)
      out.push(xy[2 * i]!, xy[2 * i + 1]!); // exact at a vertex
    else if (t <= 0) out.push(xy[2 * i - 2]!, xy[2 * i - 1]!);
    else
      out.push(
        xy[2 * i - 2]! + (xy[2 * i]! - xy[2 * i - 2]!) * t,
        xy[2 * i - 1]! + (xy[2 * i + 1]! - xy[2 * i - 1]!) * t,
      );
  };
  for (let i = 1; i < cum.length; i++) {
    if (cum[i]! <= d0) continue;
    if (!out.length) at(i, d0);
    if (cum[i]! >= d1) {
      at(i, d1);
      break;
    }
    out.push(xy[2 * i]!, xy[2 * i + 1]!);
  }
  return out;
}

/** Where a polyline's centre is under water, as distances along it, in order; spans meeting at a vertex merge. */
export function wetSpans(xy: Poly, cum: Poly, water: Water): Span[] {
  const spans: Span[] = [];
  for (let i = 1; i < cum.length; i++) {
    const a = { x: xy[2 * i - 2]!, y: xy[2 * i - 1]! };
    const b = { x: xy[2 * i]!, y: xy[2 * i + 1]! };
    const c0 = cum[i - 1]!;
    const len = cum[i]! - c0;
    for (const [t0, t1] of waterSpans(a, b, water)) {
      const last = spans[spans.length - 1];
      if (last && c0 + t0 * len - last[1] < EPS) last[1] = c0 + t1 * len;
      else spans.push([c0 + t0 * len, c0 + t1 * len]);
    }
  }
  return spans;
}

/** The spans between the wet ones on a line `len` long, each cut back by `trim` where it meets the water. */
export function drySpans(wet: readonly Span[], len: number, trim: number): Span[] {
  const out: Span[] = [];
  let from = 0;
  for (const [a, b] of wet) {
    out.push([from, a - trim]);
    from = b + trim;
  }
  out.push([from, len]);
  return out.filter(([a, b]) => b - a > EPS);
}

/**
 * The polyline moved sideways by `d` (to the left of travel when d > 0, with y down), corners mitred so the
 * offset stays parallel to every leg. A polyline that ends where it starts (a loop) is mitred there too.
 */
export function offsetPolyline(xy: Poly, d: number): Float64Array {
  const n = xy.length / 2;
  const closed = n > 2 && xy[0] === xy[2 * n - 2] && xy[1] === xy[2 * n - 1];
  const normal = (leg: number) => {
    const dx = xy[2 * leg + 2]! - xy[2 * leg]!;
    const dy = xy[2 * leg + 3]! - xy[2 * leg + 1]!;
    const len = Math.hypot(dx, dy);
    return { x: dy / len, y: -dx / len };
  };
  const out = new Float64Array(xy.length);
  for (let i = 0; i < n; i++) {
    const before = i > 0 ? i - 1 : closed ? n - 2 : -1;
    const after = i < n - 1 ? i : closed ? 0 : -1;
    const a = normal(before >= 0 ? before : after);
    const b = after >= 0 ? normal(after) : a;
    // The mitre: along a + b, long enough to sit d from both legs. Capped at 4 d for a near-reversal.
    const k = d / Math.max(1 + a.x * b.x + a.y * b.y, 1 / 8);
    out[2 * i] = xy[2 * i]! + (a.x + b.x) * k;
    out[2 * i + 1] = xy[2 * i + 1]! + (a.y + b.y) * k;
  }
  return out;
}

/** A line's skin over its wet stretches (each a polyline from `slice`), or null when it stays on land. `half` is
 * half the line's width. */
export function skinPath(
  wet: readonly Poly[],
  skin: CityConfig['crossingSkin'],
  half: number,
): Path2D | null {
  if (!wet.length) return null;
  const p = new Path2D();
  for (const run of wet) {
    if (skin === 'bridge') {
      p.addPath(pathOf(offsetPolyline(run, half + RAIL_GAP), offsetPolyline(run, -(half + RAIL_GAP))));
      continue;
    }
    // Tunnel: a tick across each end of the run (the shores), square to the leg it is on
    for (const [at, from] of [
      [0, 2],
      [run.length - 2, run.length - 4],
    ] as const) {
      const x = run[at]!;
      const y = run[at + 1]!;
      const dx = x - run[from]!;
      const dy = y - run[from + 1]!;
      const r = (half + PORTAL_REACH) / Math.hypot(dx, dy);
      p.moveTo(x - dy * r, y + dx * r);
      p.lineTo(x + dy * r, y - dx * r);
    }
  }
  return p;
}
