// Shapes for the City Creator's water tool (CITY-003): whether a shape drawn corner by corner can take its next
// corner, and the brush that turns a drawn stroke into a river (smoothed, then widened). Editor code, not sim.
import { MAX_VERTICES } from '@/sim/city';
import { dist, segmentsIntersect } from '@/sim/geometry';
import type { CityConfig, Vec } from '@/sim/types';
import { place, waterOk } from './state';

type Bounds = CityConfig['bounds'];
/** A brushed river has at most this many points along its course before smoothing (so its outline stays under
 *  the vertex cap: two rounds of smoothing double it twice, and its two banks double it again). */
const BRUSH_POINTS = 60;

/** Can a shape being drawn corner by corner take `p` next, without its new edge touching the ones before? */
export function canExtend(line: readonly Vec[], p: Vec): boolean {
  const last = line.at(-1);
  if (!last) return true;
  if (line.length >= MAX_VERTICES || (p.x === last.x && p.y === last.y)) return false;
  for (let i = 0; i + 2 < line.length; i++)
    if (segmentsIntersect(line[i]!, line[i + 1]!, last, p)) return false;
  // …nor folding back along the edge before it
  const prev = line.at(-2);
  return !prev || !(segmentsIntersect(prev, prev, last, p) || segmentsIntersect(p, p, prev, last));
}

const lerp = (a: Vec, b: Vec, t: number): Vec => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** Chaikin's corner cutting on an open line: each round swaps every corner for two points a quarter of the way
 *  along its edges. The ends stay put. */
export function chaikin(line: readonly Vec[], rounds = 2): Vec[] {
  let pts = [...line];
  for (let r = 0; r < rounds && pts.length > 2; r++) {
    const next = [pts[0]!];
    for (let i = 0; i + 1 < pts.length; i++) {
      if (i > 0) next.push(lerp(pts[i]!, pts[i + 1]!, 0.25));
      if (i + 2 < pts.length) next.push(lerp(pts[i]!, pts[i + 1]!, 0.75));
    }
    next.push(pts.at(-1)!);
    pts = next;
  }
  return pts;
}

/** A line widened to `width`: out along one bank and back along the other, square at the ends. */
export function offset(line: readonly Vec[], width: number): Vec[] {
  const left: Vec[] = [];
  const right: Vec[] = [];
  line.forEach((p, i) => {
    const a = line[Math.max(0, i - 1)]!;
    const b = line[Math.min(line.length - 1, i + 1)]!;
    const k = width / 2 / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
    const n = { x: -(b.y - a.y) * k, y: (b.x - a.x) * k };
    left.push({ x: p.x + n.x, y: p.y + n.y });
    right.push({ x: p.x - n.x, y: p.y - n.y });
  });
  return [...left, ...right.reverse()];
}

const inside = (p: Vec, { w, h }: Bounds) => p.x >= 0 && p.y >= 0 && p.x <= w && p.y <= h;

/** Where the line from `a` (on the map) towards `b` (off it) leaves the map. */
function toEdge(a: Vec, b: Vec, { w, h }: Bounds): Vec {
  let t = 1;
  if (b.x < 0) t = Math.min(t, a.x / (a.x - b.x));
  if (b.x > w) t = Math.min(t, (w - a.x) / (b.x - a.x));
  if (b.y < 0) t = Math.min(t, a.y / (a.y - b.y));
  if (b.y > h) t = Math.min(t, (h - a.y) / (b.y - a.y));
  return lerp(a, b, t);
}

/** Points at least `step` apart, keeping both ends. */
function resample(line: readonly Vec[], step: number): Vec[] {
  const out = [line[0]!];
  for (const p of line.slice(1, -1)) if (dist(p, out.at(-1)!) >= step) out.push(p);
  out.push(line.at(-1)!);
  return out;
}

/** The river a stroke draws: the stroke on the map (an end drawn off it stops at the edge, both banks on it),
 *  smoothed and widened. `ok` is false when the outline crosses itself (a bend tighter than the river is wide),
 *  and null means there is too little of it to make one. */
export function river(
  stroke: readonly Vec[],
  width: number,
  bounds: Bounds,
): { poly: Vec[]; ok: boolean } | null {
  const first = stroke.findIndex((p) => inside(p, bounds));
  const last = stroke.findLastIndex((p) => inside(p, bounds));
  if (first < 0) return null;
  const line = stroke.slice(first, last + 1);
  if (first > 0) line.unshift(toEdge(stroke[first]!, stroke[first - 1]!, bounds));
  if (last < stroke.length - 1) line.push(toEdge(stroke[last]!, stroke[last + 1]!, bounds));
  const course = line.map((p) => place({ bounds }, p));
  let length = 0;
  for (let i = 1; i < course.length; i++) length += dist(course[i - 1]!, course[i]!);
  if (length < width) return null;

  const mid = chaikin(resample(course, Math.max(width, length / BRUSH_POINTS)));
  const banks = offset(mid, width).map((p) => place({ bounds }, p));
  // An end on the edge keeps both banks on it, so the river runs off the map square
  const pin = (i: number, end: Vec) => {
    const q = banks[i]!;
    banks[i] = {
      x: end.x === 0 || end.x === bounds.w ? end.x : q.x,
      y: end.y === 0 || end.y === bounds.h ? end.y : q.y,
    };
  };
  const [a, b] = [mid[0]!, mid.at(-1)!];
  pin(0, a);
  pin(banks.length - 1, a);
  pin(mid.length - 1, b);
  pin(mid.length, b);
  const poly = banks.filter((p, i) => {
    const q = banks[(i + 1) % banks.length]!;
    return p.x !== q.x || p.y !== q.y;
  });
  return { poly, ok: waterOk(poly) };
}
