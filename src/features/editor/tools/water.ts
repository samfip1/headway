// The City Creator's water tools (CITY-003).
//
// Drawing: tap corner by corner, and tap the first corner (or the last one again, as a double-click does) to
// close the shape. A corner whose edge would cross the shape isn't taken. With the river brush, a drag draws the
// river's course instead; it is smoothed and widened as it goes, and kept only if its outline doesn't cross itself.
// Otherwise a drag pans, and a tap on something already there picks it.
//
// Editing the picked water, with Select or Water: drag a corner to move it, or the dot halfway along an edge to
// add a corner there. Alt-click a corner to take it away, or hold it on a touch screen. A move that would make the
// edges cross stops where it last fitted, so no edit can make a shape the city format refuses.
import type { Tool } from '@/input/attach';
import type { PointerKind } from '@/input/gestures';
import { HIT_PX, HIT_PX_COARSE } from '@/input/hit';
import { LONG_PRESS_MS } from '@/input/tools/drop';
import type { Camera } from '@/render/camera';
import { MAX_VERTICES } from '@/sim/city';
import { dist } from '@/sim/geometry';
import type { CityConfig, Vec, World } from '@/sim/types';
import { canExtend, river } from '../polygon';
import { type EditorHit, pickOf, place, type Selection, waterOk } from '../state';

export type Brush = { mode: 'corners' | 'river'; width: number };

/** A shape on its way, as the map draws it: corners so far (`closed` false), or a river's outline. `ok` says
 *  whether it would be taken: for corners, whether it closes cleanly. */
export interface Sketch {
  pts: Vec[];
  closed: boolean;
  ok: boolean;
}

const reach = (kind: PointerKind, zoom: number) => (kind === 'touch' ? HIT_PX_COARSE : HIT_PX) / zoom;

/** The point nearest `p` within `r`, by index; -1 if none. */
function nearest(pts: readonly Vec[], p: Vec, r: number): number {
  let best = -1;
  pts.forEach((q, i) => {
    const d = dist(p, q);
    if (d <= r && (best < 0 || d < dist(p, pts[best]!))) best = i;
  });
  return best;
}

/** Halfway along each edge, where a new corner can go. */
export const midpoints = (poly: readonly Vec[]): Vec[] =>
  poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length]!;
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  });

interface DrawOptions {
  camera: Camera;
  city: () => CityConfig;
  brush: () => Brush;
  shift: () => boolean;
  sketch(s: Sketch | null): void;
  add(poly: Vec[]): void;
  pick(s: Selection): void;
}

export interface DrawTool extends Tool<EditorHit> {
  /** Drops a shape on its way; false if there was none. */
  drop(): boolean;
  /** Takes back its last corner; false if there was none. */
  back(): boolean;
}

export function drawTool(o: DrawOptions): DrawTool {
  let pts: Vec[] = [];
  let stroke: Vec[] | null = null;
  let last: Vec = { x: 0, y: 0 };
  const show = () => o.sketch(pts.length ? { pts, closed: false, ok: pts.length < 3 || waterOk(pts) } : null);
  const brushed = () => stroke && river(stroke, o.brush().width, o.city().bounds);
  return {
    onDown(p) {
      last = p.screen;
      stroke = o.brush().mode === 'river' && !pts.length ? [p.world] : null;
      return true;
    },
    onMove(p) {
      if (!stroke) {
        o.camera.panBy(p.screen.x - last.x, p.screen.y - last.y);
        last = p.screen;
        return;
      }
      stroke.push(p.world);
      const r = brushed();
      o.sketch(r ? { pts: r.poly, closed: true, ok: r.ok } : { pts: stroke, closed: false, ok: false });
    },
    onUp(p) {
      if (stroke && !p.tap) {
        const r = brushed();
        if (r?.ok) o.add(r.poly);
        stroke = null;
        return o.sketch(null);
      }
      stroke = null;
      if (!p.tap) return;
      if (!pts.length && (p.hit || o.brush().mode === 'river')) return o.pick(pickOf(p.hit));
      const r = reach(p.kind, o.camera.zoom);
      const near = (q?: Vec) => !!q && dist(p.world, q) <= r;
      if (near(pts.at(-1)) || (pts.length >= 3 && near(pts[0]))) {
        if (pts.length >= 3 && waterOk(pts)) {
          o.add(pts);
          pts = [];
          show();
        }
        return;
      }
      const at = place(o.city(), p.world, o.shift());
      if (!canExtend(pts, at)) return;
      if (!pts.length) o.pick(null);
      pts = [...pts, at];
      show();
    },
    onCancel() {
      if (stroke) o.sketch(null);
      stroke = null;
      show();
    },
    drop() {
      const had = pts.length > 0;
      pts = [];
      show();
      return had;
    },
    back() {
      const had = pts.length > 0;
      pts = pts.slice(0, -1);
      show();
      return had;
    },
  };
}

interface EditOptions {
  camera: Camera;
  /** The preview world: its water changes as a corner is dragged, and the draft once, at the end. */
  world: () => World;
  draft: () => CityConfig;
  /** The water whose corners can be moved: the picked water, with Select or Water. */
  editing: () => number | null;
  shift: () => boolean;
  alt: () => boolean;
  set(index: number, poly: Vec[]): void;
  restore(): void;
}

export function cornersTool(o: EditOptions): Tool<EditorHit> {
  let job: { index: number; poly: Vec[]; at: number; changed: boolean; timer?: number } | null = null;
  const remove = (index: number, poly: Vec[], at: number) => {
    const next = poly.toSpliced(at, 1);
    if (waterOk(next)) o.set(index, next);
  };
  const end = () => {
    if (job?.timer) clearTimeout(job.timer);
    job = null;
  };
  return {
    onDown(p) {
      const index = o.editing();
      const poly = index === null ? undefined : o.draft().water[index];
      if (index === null || !poly) return false;
      const r = reach(p.kind, o.camera.zoom);
      const corner = nearest(poly, p.world, r);
      if (corner >= 0) {
        if (o.alt()) return (remove(index, poly, corner), true);
        job = { index, poly, at: corner, changed: false };
        if (p.kind === 'touch')
          job.timer = window.setTimeout(() => {
            remove(index, poly, corner);
            job = null;
          }, LONG_PRESS_MS);
        return true;
      }
      const mid = poly.length < MAX_VERTICES ? nearest(midpoints(poly), p.world, r) : -1;
      if (mid < 0) return false;
      const at = place(o.draft(), midpoints(poly)[mid]!);
      job = { index, poly: poly.toSpliced(mid + 1, 0, at), at: mid + 1, changed: true };
      return true;
    },
    onMove(p) {
      if (!job) return;
      clearTimeout(job.timer);
      const next = job.poly.with(job.at, place(o.draft(), p.world, o.shift()));
      if (!waterOk(next)) return;
      job.poly = next;
      job.changed = true;
      const w = o.world();
      w.city = { ...w.city, water: w.city.water.with(job.index, next) };
    },
    onUp() {
      if (job?.changed) o.set(job.index, job.poly);
      end();
    },
    onCancel() {
      if (job?.changed) o.restore();
      end();
    },
  };
}
