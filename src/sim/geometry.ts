// Exact, deterministic 2D helpers (MAP-002, tech spec §7.3). Only + − × ÷ and Math.sqrt.
// Water is a list of polygons combined with the even-odd rule: a polygon inside another one is an island.
import { GEOMETRY_EPSILON as EPS } from '@/content/balance';
import type { Vec } from './types';

export function dist2(a: Vec, b: Vec): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return dx * dx + dy * dy;
}

export function dist(a: Vec, b: Vec): number {
  return Math.sqrt(dist2(a, b));
}

/** 1 if a → b → c turns counter-clockwise (y up), −1 clockwise, 0 if collinear within ε. */
export function orient(a: Vec, b: Vec, c: Vec): -1 | 0 | 1 {
  const v = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  return v > EPS ? 1 : v < -EPS ? -1 : 0;
}

/** For p collinear with a–b: is it between them? */
function onSegment(p: Vec, a: Vec, b: Vec): boolean {
  return (
    Math.min(a.x, b.x) - EPS <= p.x &&
    p.x <= Math.max(a.x, b.x) + EPS &&
    Math.min(a.y, b.y) - EPS <= p.y &&
    p.y <= Math.max(a.y, b.y) + EPS
  );
}

/** Do segments a–b and c–d share at least one point (touching and collinear overlap included)? */
export function segmentsIntersect(a: Vec, b: Vec, c: Vec, d: Vec): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (o1 !== o2 && o3 !== o4) return true;
  return (
    (o1 === 0 && onSegment(c, a, b)) ||
    (o2 === 0 && onSegment(d, a, b)) ||
    (o3 === 0 && onSegment(a, c, d)) ||
    (o4 === 0 && onSegment(b, c, d))
  );
}

function insideXY(x: number, y: number, poly: readonly Vec[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Even-odd (ray casting) test. Points exactly on an edge may go either way, but always the same way. */
export function pointInPolygon(p: Vec, poly: readonly Vec[]): boolean {
  return insideXY(p.x, p.y, poly);
}

function inWaterXY(x: number, y: number, water: readonly (readonly Vec[])[]): boolean {
  let inside = false;
  for (const poly of water) if (insideXY(x, y, poly)) inside = !inside;
  return inside;
}

/** Inside an odd number of water polygons (so islands, drawn as polygons inside water, are land). */
export function inWater(p: Vec, water: readonly (readonly Vec[])[]): boolean {
  return inWaterXY(p.x, p.y, water);
}

/**
 * The wet stretches of the segment a → b, as [t0, t1] fractions along it, and how many times it goes from land
 * into water. It finds every point where the segment meets a shoreline, then tests the middle of each stretch
 * between them, so corner hits, grazing touches and runs along a shore need no special cases. Edits only, not a
 * per-tick path: it allocates small arrays.
 */
function wetStretches(
  a: Vec,
  b: Vec,
  water: readonly (readonly Vec[])[],
): { spans: [number, number][]; entries: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const ts = [0, 1];
  for (const poly of water) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const p = poly[j]!;
      const q = poly[i]!;
      if (!segmentsIntersect(a, b, p, q)) continue;
      const ex = q.x - p.x;
      const ey = q.y - p.y;
      const den = dx * ey - dy * ex;
      if (den > EPS || den < -EPS) ts.push(((p.x - a.x) * ey - (p.y - a.y) * ex) / den);
      else
        ts.push(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, ((q.x - a.x) * dx + (q.y - a.y) * dy) / len2); // overlap: both edge ends
    }
  }
  ts.sort((s, t) => s - t);
  const spans: [number, number][] = [];
  let entries = 0;
  let wasWet = inWaterXY(a.x, a.y, water);
  for (let k = 1; k < ts.length; k++) {
    const t0 = Math.max(0, ts[k - 1]!);
    const t1 = Math.min(1, ts[k]!);
    if (t1 - t0 <= EPS) continue;
    const tm = (t0 + t1) / 2;
    const wet = inWaterXY(a.x + dx * tm, a.y + dy * tm, water);
    if (wet && !wasWet) entries++;
    if (wet) {
      if (wasWet && spans.length) spans[spans.length - 1]![1] = t1;
      else spans.push([t0, t1]);
    }
    wasWet = wet;
  }
  return { spans, entries };
}

const waterEntries = (a: Vec, b: Vec, water: readonly (readonly Vec[])[]) =>
  wetStretches(a, b, water).entries;

/** The stretches of a → b under water, as [t0, t1] fractions of its length, in order (CANVAS-006 skins them). */
export const waterSpans = (a: Vec, b: Vec, water: readonly (readonly Vec[])[]) =>
  wetStretches(a, b, water).spans;

/** Times the segment a → b enters this one polygon. */
export function segmentPolygonCrossings(a: Vec, b: Vec, poly: readonly Vec[]): number {
  return waterEntries(a, b, [poly]);
}

/** Crossings a path needs: how many times it goes from land into water along all its legs (tech spec §7.3). */
export function crossingsForPolyline(pts: readonly Vec[], water: readonly (readonly Vec[])[]): number {
  let n = 0;
  for (let i = 1; i < pts.length; i++) n += waterEntries(pts[i - 1]!, pts[i]!, water);
  return n;
}

/** Shortest distance from p to the segment a–b. No allocation: safe for hit testing. */
export function distPointSegment(p: Vec, a: Vec, b: Vec): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  const x = a.x + dx * t - p.x;
  const y = a.y + dy * t - p.y;
  return Math.sqrt(x * x + y * y);
}

/** Do any two non-adjacent edges touch? O(n²), fine for the ≤ 512-vertex cap (MAP-001). */
// ponytail: adjacent edges that fold back onto each other (a zero-width spike) are not detected; add if a city needs it.
export function polygonSelfIntersects(poly: readonly Vec[]): boolean {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // first and last edges share vertex 0
      if (segmentsIntersect(poly[i]!, poly[i + 1]!, poly[j]!, poly[(j + 1) % n]!)) return true;
    }
  }
  return false;
}

/** Axis-aligned bounds. An empty list gives ±Infinity (never stored in the world). */
export function bbox(pts: readonly Vec[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}
