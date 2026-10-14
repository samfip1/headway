// The map camera (CANVAS-002, tech spec §8): the world point at the centre of the screen, and how far in.
// Screen units are CSS pixels; applyTo() adds the backing-store scale. Render-side only.
import { CHASE_K } from '@/content/balance';
import type { Vec } from '@/sim/types';

/** As far out as the view goes, unless the whole city needs more (`Camera.minZoom`): phones do (UI-019). */
export const MIN_ZOOM = 0.35;
export const MAX_ZOOM = 3;
/** How far past the city edge the view may go, as a fraction of the city's size. */
export const MARGIN = 0.1;
/** Seconds after the player last moved the camera before auto-fit may move it. */
export const AUTO_FIT_DELAY = 4;

type Pose = { x: number; y: number; zoom: number };

/** An axis-aligned box in world units. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** CSS px along each side of the view: what the HUD covers, or what a fitted view keeps clear. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
/** The same inset on every side, or `by` px more than `i` on each. */
export const inset = (by: number, i: Insets = { top: 0, right: 0, bottom: 0, left: 0 }): Insets => ({
  top: i.top + by,
  right: i.right + by,
  bottom: i.bottom + by,
  left: i.left + by,
});

const clampTo = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * The centre on one axis, where the clear part of the view runs from `before` to `after` world units either side of
 * it: that part stays inside the city plus MARGIN, or is centred on the city when it is wider than that.
 */
function clampAxis(c: number, before: number, after: number, size: number): number {
  const lo = -MARGIN * size + before;
  const hi = size * (1 + MARGIN) - after;
  return lo > hi ? size / 2 + (before - after) / 2 : clampTo(c, lo, hi);
}

/** The bounding box of every `pos` into `out`, or null when there are none. */
export function bboxOf(items: readonly { pos: Vec }[], out: Box): Box | null {
  if (!items.length) return null;
  out.x0 = out.y0 = Infinity;
  out.x1 = out.y1 = -Infinity;
  for (const { pos } of items) {
    out.x0 = Math.min(out.x0, pos.x);
    out.y0 = Math.min(out.y0, pos.y);
    out.x1 = Math.max(out.x1, pos.x);
    out.y1 = Math.max(out.y1, pos.y);
  }
  return out;
}

export class Camera {
  /** The world point at the centre of the viewport. */
  x: number;
  y: number;
  /** CSS pixels per world unit. */
  zoom = 1;
  /** Viewport size in CSS pixels. */
  w = 1;
  h = 1;
  /** Kept clear along each side of the view, CSS px: the HUD plus a hit radius in the game (GameScreen). */
  pad: Insets = inset(0);
  /** The player's "camera auto-fit" setting. */
  autoFit = true;
  /** The player's setting for easing towards a station about to overcrowd (CANVAS-009). */
  nudge = true;
  /** Set while the player is dragging: the camera never moves by itself then (design spec §7). */
  held = false;
  /** Reduced motion: auto-fit jumps instead of easing. */
  snap = false;
  private idle = Infinity; // seconds since the player last moved the camera
  private readonly target = { x: 0, y: 0, zoom: 1 };
  private glider: { from: Pose; to: Pose; t: number; s: number; done: () => void } | null = null;

  constructor(private readonly bounds: { w: number; h: number }) {
    this.x = bounds.w / 2;
    this.y = bounds.h / 2;
  }

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    this.clamp();
  }

  worldToScreen(p: Vec, out: Vec): Vec {
    out.x = (p.x - this.x) * this.zoom + this.w / 2;
    out.y = (p.y - this.y) * this.zoom + this.h / 2;
    return out;
  }

  screenToWorld(p: Vec, out: Vec): Vec {
    out.x = (p.x - this.w / 2) / this.zoom + this.x;
    out.y = (p.y - this.h / 2) / this.zoom + this.y;
    return out;
  }

  /** The player zooms by `factor` at screen point (sx, sy); the world point under it stays put. */
  zoomAt(sx: number, sy: number, factor: number): void {
    const z = clampTo(this.zoom * factor, this.minZoom, MAX_ZOOM);
    this.x += (sx - this.w / 2) * (1 / this.zoom - 1 / z);
    this.y += (sy - this.h / 2) * (1 / this.zoom - 1 / z);
    this.zoom = z;
    this.clamp();
    this.idle = 0;
  }

  /** The player drags the map by (dx, dy) CSS pixels. */
  panBy(dx: number, dy: number): void {
    this.x -= dx / this.zoom;
    this.y -= dy / this.zoom;
    this.clamp();
    this.idle = 0;
  }

  /** Puts `p` in the middle of the view, as far as the city edge allows. Counts as the player moving it. */
  centreOn(p: Vec): void {
    this.x = p.x;
    this.y = p.y;
    this.clamp();
    this.idle = 0;
  }

  /** MIN_ZOOM, or further out where a small view needs it to show the whole city clear of `pad`. */
  get minZoom(): number {
    const { pad, w, h, bounds } = this;
    return Math.min(
      MIN_ZOOM,
      Math.max(1, w - pad.left - pad.right) / bounds.w,
      Math.max(1, h - pad.top - pad.bottom) / bounds.h,
    );
  }

  /** Zoom within [minZoom, MAX_ZOOM], and the clear part of the view inside the city plus MARGIN. */
  clamp(): void {
    const { pad, w, h } = this;
    this.zoom = clampTo(this.zoom, this.minZoom, MAX_ZOOM);
    const z = this.zoom;
    this.x = clampAxis(this.x, (w / 2 - pad.left) / z, (w / 2 - pad.right) / z, this.bounds.w);
    this.y = clampAxis(this.y, (h / 2 - pad.top) / z, (h / 2 - pad.bottom) / z, this.bounds.h);
  }

  /** Frames `box` clear of `pad`, as far as the zoom range allows. */
  fit(box: Box): void {
    this.fitInto(box, this);
    this.clamp();
  }

  /**
   * Once per frame, and only once the player has been hands-off for AUTO_FIT_DELAY seconds. With the nudge on and an
   * `urgent` point (a station past the danger level), pans the least way that brings it in view clear of `pad`,
   * and does nothing else meanwhile. Otherwise, with auto-fit on, eases out until `box` (every station) is in view
   * clear of `pad`. Auto-fit only ever zooms out, and stops once the box is in view.
   */
  update(dt: number, box: Box | null, urgent: Vec | null = null): void {
    const g = this.glider;
    if (g) {
      g.t = this.snap ? g.s : Math.min(g.s, g.t + dt);
      const e = g.s > 0 ? 1 - (1 - g.t / g.s) ** 3 : 1; // eased out
      this.x = g.from.x + (g.to.x - g.from.x) * e;
      this.y = g.from.y + (g.to.y - g.from.y) * e;
      this.zoom = g.from.zoom + (g.to.zoom - g.from.zoom) * e;
      this.clamp();
      if (g.t < g.s) return;
      this.glider = null;
      g.done();
      return;
    }
    this.idle = this.held ? 0 : this.idle + dt;
    if (this.idle < AUTO_FIT_DELAY) return;
    const k = this.snap ? 1 : 1 - Math.exp(-CHASE_K.camera * dt);
    if (this.nudge && urgent) {
      const { x, y } = urgent;
      if (this.shows({ x0: x, y0: y, x1: x, y1: y })) return;
      const { pad, w, h, zoom: z } = this;
      this.x += (clampTo(this.x, x - (w / 2 - pad.right) / z, x + (w / 2 - pad.left) / z) - this.x) * k;
      this.y += (clampTo(this.y, y - (h / 2 - pad.bottom) / z, y + (h / 2 - pad.top) / z) - this.y) * k;
      this.clamp();
      return;
    }
    if (!this.autoFit || !box || this.shows(box)) return;
    const t = this.fitInto(box, this.target, this.zoom);
    this.x += (t.x - this.x) * k;
    this.y += (t.y - this.y) * k;
    this.zoom += (t.zoom - this.zoom) * k;
    this.clamp();
  }

  /**
   * Eases over `seconds` to frame `box` clear of `pad`, never zooming in: the game-over pull-out (UI-015). It runs in
   * update(), ahead of auto-fit and the nudge; under `snap` it lands at the next update. Resolves once it has landed.
   */
  glide(box: Box, seconds: number): Promise<void> {
    this.glider?.done();
    const to = this.fitInto(box, { x: 0, y: 0, zoom: 1 }, this.zoom);
    const from = { x: this.x, y: this.y, zoom: this.zoom };
    return new Promise((done) => (this.glider = { from, to, t: 0, s: seconds, done }));
  }

  /** Sets the context so drawing in world units lands on the right device pixels. */
  applyTo(ctx: CanvasRenderingContext2D, scale: number): void {
    const k = scale * this.zoom;
    ctx.setTransform(
      k,
      0,
      0,
      k,
      scale * (this.w / 2 - this.x * this.zoom),
      scale * (this.h / 2 - this.y * this.zoom),
    );
  }

  /** The view that frames `b` clear of `pad`, zoomed in no further than `most`, into `out`. */
  private fitInto<T extends { x: number; y: number; zoom: number }>(b: Box, out: T, most = MAX_ZOOM): T {
    const { pad, w, h } = this;
    const zx = Math.max(1, w - pad.left - pad.right) / Math.max(1e-6, b.x1 - b.x0);
    const zy = Math.max(1, h - pad.top - pad.bottom) / Math.max(1e-6, b.y1 - b.y0);
    out.zoom = clampTo(Math.min(zx, zy), this.minZoom, most);
    // The box's middle goes to the middle of the clear part, which is off the view's centre by half the difference
    out.x = (b.x0 + b.x1) / 2 + (pad.right - pad.left) / (2 * out.zoom);
    out.y = (b.y0 + b.y1) / 2 + (pad.bottom - pad.top) / (2 * out.zoom);
    return out;
  }

  /** `b` is clear of `pad`, give or take 1 px, so the ease settles instead of creeping towards an exact fit forever. */
  private shows(b: Box): boolean {
    const { x, y, zoom: z, w, h, pad } = this;
    return (
      (b.x0 - x) * z + w / 2 >= pad.left - 1 &&
      (b.x1 - x) * z + w / 2 <= w - pad.right + 1 &&
      (b.y0 - y) * z + h / 2 >= pad.top - 1 &&
      (b.y1 - y) * z + h / 2 <= h - pad.bottom + 1
    );
  }
}
