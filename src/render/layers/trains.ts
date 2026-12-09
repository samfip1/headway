// Trains (CANVAS-007, design spec §8). Each car is a 26 × 12 capsule in its line's colour, with up to 6 riders
// inside as their destination glyphs in --land. The leading car's headlight lights a 40° cone ahead (18 %, fading
// out ahead), which dims while the train stands at a stop (k 10). Under reduced motion, and in High Contrast, which
// has no glows, the headlight is a static dot in --text-1 instead. Picking a line in the strip dims the other
// lines' trains too. A bullet train (TRAIN-006) is one car with a pointed nose the way it travels.
//
// Smooth at any frame rate and speed: the sim keeps where a train was before the last tick (`prev`), and the train
// is drawn back along its track by the part of that tick's travel that alpha hasn't reached yet. The cars sit
// evenly either side of that point, each a chord of the track, so they follow it through bends; a train that turns
// at a terminus doesn't move, its other end leads. Each car keeps its place in the train from frame to frame
// whichever way the track runs, so riders stay in their car.
//
// Nothing teleports. A car that jumps (its train moved to another line or back from a shunt, or the track under it
// changed at the end of a detour) fades out where it was and in where it is. A shunting train fades out meanwhile,
// one going back to the depot fades out where it last stood, and a carriage added or taken off fades in or out
// while the train slides back to centred.
//
// Nothing is allocated per train or car each frame, except the track of a train on a detour (rebuilt each frame,
// briefly after an edit) and the fading picture a jump leaves. 28 trains of 3 cars, 12 riders each: 0.5 ms a frame.
import { BULLET_CRUISE_SPEED, CHASE_K, CORRIDOR_OFFSET, DT, TRAIN_CRUISE_SPEED } from '@/content/balance';
import { legsFor } from '@/sim/line-geometry';
import { detourGeometry } from '@/sim/trains';
import type { Id, Line, Vec, World } from '@/sim/types';
import { Channel, ChannelMap } from '../channel';
import type { LayerFactory } from '../renderer';
import { fillGlyph } from '../symbols';
import { type CanvasTheme, css } from '../theme';
import { DIM } from './lines';

/** A car, world units: length, width, and its distance to the next car's (a gap of 3). */
export const CAR_LENGTH = 26;
const CAR_WIDTH = 12;
export const CAR_PITCH = CAR_LENGTH + 3;
const HALF = CAR_LENGTH / 2;
/** Riders: glyph size, and the spacing of the 3 × 2 grid they sit in. */
const RIDER_SIZE = 5;
const RIDER_ALONG = 7.5;
const RIDER_ACROSS = 2.9;
const PER_CAR = 6;
/** Headlight: the cone's half-angle, reach and strength; the reduced-motion dot's gap ahead of the nose and size. */
const CONE_HALF = (20 * Math.PI) / 180;
const CONE_LENGTH = 40;
const CONE_ALPHA = 0.18;
const DOT_GAP = 3;
const DOT_R = 2.5;
/** A bullet's nose: how far its tip reaches past the car, and where along the car it starts to taper. */
const NOSE_TIP = HALF + 3;
const NOSE_START = HALF - 10;
const NOSE_OUTLINE = 1.5;
/** The furthest a train can go in a tick; anything further between ticks wasn't driving. */
const STEP_MAX = Math.max(TRAIN_CRUISE_SPEED, BULLET_CRUISE_SPEED) * DT + 0.01;
const TAU = 2 * Math.PI;

interface Drawn {
  /** x, y, ux, uy per car. */
  poses: Float64Array;
  /** Each car's own fade: one that jumped fades in where it is. */
  carA: Float64Array;
  n: number;
  /** Which end of the track car 0 is at: 1 the far end (more distance along it), -1 the near end. */
  order: 1 | -1;
  /** Eases the train back to centred after a carriage change, in distance along the track. */
  shift: Channel;
  /** The leading car (-1: none), and which way it faces. */
  lead: number;
  fx: number;
  fy: number;
  slot: number;
  line: Id | null;
  bullet: boolean;
  fade: Channel;
  light: Channel;
  seen: number;
}

const blank = (): Drawn => ({
  poses: new Float64Array(0),
  carA: new Float64Array(0),
  n: 0,
  order: 1,
  shift: new Channel(0, CHASE_K.enter),
  lead: -1,
  fx: 1,
  fy: 0,
  slot: 0,
  line: null,
  bullet: false,
  fade: new Channel(0, CHASE_K.enter),
  light: new Channel(0, CHASE_K.light),
  seen: 0,
});

const scratch = { x: 0, y: 0 };
const scratch2 = { x: 0, y: 0 };
/** This frame's cars of one train, car 0 at the far end: x, y, ux, uy each. */
let laid = new Float64Array(32);

/** The point `d` along a polyline, into `out`. A loop wraps round; past an open end the last segment carries on. */
function at(pts: Float64Array, cum: Float64Array, loop: boolean, d: number, out: Vec): Vec {
  const n = cum.length;
  const total = cum[n - 1]!;
  if (loop && total > 0) d -= Math.floor(d / total) * total;
  let lo = 0;
  let hi = n - 1;
  if (d <= 0) hi = 1;
  else if (d >= total) lo = n - 2;
  else
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid]! <= d) lo = mid;
      else hi = mid;
    }
  const span = cum[hi]! - cum[lo]!;
  const f = span > 0 ? (d - cum[lo]!) / span : 0;
  out.x = pts[2 * lo]! + (pts[2 * hi]! - pts[2 * lo]!) * f;
  out.y = pts[2 * lo + 1]! + (pts[2 * hi + 1]! - pts[2 * lo + 1]!) * f;
  return out;
}

const gap = (ax: number, ay: number, bx: number, by: number) => Math.sqrt((ax - bx) ** 2 + (ay - by) ** 2);

function lineOf(w: Readonly<World>, id: Id | null): Line | undefined {
  for (const l of w.lines) if (l.id === id) return l;
  return undefined;
}

function grow(d: Drawn, n: number): void {
  if (d.carA.length >= n) return;
  const poses = new Float64Array(4 * n);
  poses.set(d.poses);
  const carA = new Float64Array(n);
  carA.set(d.carA);
  Object.assign(d, { poses, carA });
}

export const trains: LayerFactory = () => {
  const drawn = new Map<Id, Drawn>();
  /** Pictures fading out: trains gone to the depot, and cars where they were before a jump. */
  const ghosts: Drawn[] = [];
  const dims = new ChannelMap<Id>(CHASE_K.emphasis, 1);
  let forWorld: Readonly<World> | null = null;
  let lastTick = 0;
  let frame = 0;
  let forTheme: CanvasTheme | null = null;
  let colours: string[] = [];
  let cones: CanvasGradient[] = [];
  let land = '';
  let ink = '';

  /** Leaves car `i` of `d` fading out where it is (with the headlight, if it leads). */
  const ghostCar = (d: Drawn, i: number) => {
    const a = d.fade.value * d.carA[i]!;
    if (a < 0.01) return;
    const leads = i === d.lead;
    ghosts.push({
      ...blank(),
      poses: d.poses.slice(4 * i, 4 * i + 4),
      carA: Float64Array.of(1),
      n: 1,
      lead: leads ? 0 : -1,
      fx: d.fx,
      fy: d.fy,
      slot: d.slot,
      line: d.line,
      bullet: d.bullet,
      fade: Object.assign(new Channel(a, CHASE_K.enter), { target: 0 }),
      light: new Channel(leads ? d.light.value : 0, CHASE_K.light),
    });
    if (leads) d.light.value = 0;
  };

  return (ctx, world, { alpha, dt, motion, line: picked }, theme) => {
    if (world !== forWorld) {
      drawn.clear();
      ghosts.length = 0;
      forWorld = world;
      lastTick = world.tick;
    }
    if (theme !== forTheme) {
      colours = theme.lines.map((c) => css(c));
      cones = theme.lines.map((c) => {
        const g = ctx.createLinearGradient(HALF, 0, HALF + CONE_LENGTH, 0);
        g.addColorStop(0, css({ ...c, a: c.a * CONE_ALPHA }));
        g.addColorStop(1, css({ ...c, a: 0 }));
        return g;
      });
      land = css(theme.land);
      ink = css(theme['text-1']);
      forTheme = theme;
    }
    frame++;
    // How far a car can move in a frame without jumping: the ticks run, one more for alpha, and a corridor shift
    const reach = (Math.max(0, world.tick - lastTick) + 1) * STEP_MAX + CORRIDOR_OFFSET;
    lastTick = world.tick;
    const cone = motion === 'full' && theme.lineGlow > 0;
    const fadeStep = motion === 'reduced' ? 1 : 1 - Math.exp(-CHASE_K.enter * dt);
    for (const l of world.lines) {
      const c = dims.get(l.id);
      c.target = picked === null || picked === l.id ? 1 : DIM;
      c.step(dt, motion);
    }

    for (const t of world.trains) {
      let d = drawn.get(t.id);
      if (!d) drawn.set(t.id, (d = blank()));
      d.seen = frame;
      d.bullet = t.kind === 'bullet';
      const line = lineOf(world, t.line);
      const g = t.detour ? detourGeometry(t.detour) : line && legsFor(world as World, line.id);
      d.fade.target = g ? 1 : 0; // shunting: no track
      d.light.target = g && t.dwell === 0 ? 1 : 0;
      if (line) {
        d.slot = line.slot;
        d.line = line.id;
      }
      if (!g || g.cum.length < 2) continue; // shunting: stays where it was drawn last
      const { pts, cum } = g;
      const loop = !t.detour && !!line?.loop;

      // Back along the track by the part of the last tick still to come. Which way is back: whichever side is
      // where it was (the track may have turned it round at a terminus, or wrapped it round a loop).
      const now = at(pts, cum, loop, t.dist, scratch);
      let step = gap(now.x, now.y, t.prev.x, t.prev.y);
      if (step > STEP_MAX) step = 0; // an edit while paused moved it: draw it where it is
      let from = t.dist;
      if (step > 0) {
        const p = at(pts, cum, loop, t.dist - step, scratch);
        const behind = gap(p.x, p.y, t.prev.x, t.prev.y);
        const q = at(pts, cum, loop, t.dist + step, scratch);
        const ahead = gap(q.x, q.y, t.prev.x, t.prev.y);
        // Round a bend the track is longer than the straight line: go on by what is left (exact past the bend)
        from = behind <= ahead ? t.dist - step - behind : t.dist + step + ahead;
      }
      const mid = from + (t.dist - from) * alpha;

      // Lay the cars out, car 0 at the far end
      const n = 1 + t.cars;
      grow(d, n);
      if (d.n > 0 && n !== d.n) d.shift.value -= (d.order * (n - d.n) * CAR_PITCH) / 2; // the old cars stay put
      const shift = d.shift.step(dt, motion);
      if (laid.length < 4 * n) laid = new Float64Array(8 * n);
      for (let j = 0; j < n; j++) {
        const c = mid + shift + ((n - 1) / 2 - j) * CAR_PITCH;
        const f = at(pts, cum, loop, c + HALF, scratch);
        const b = at(pts, cum, loop, c - HALF, scratch2);
        const len = gap(f.x, f.y, b.x, b.y);
        laid[4 * j] = (f.x + b.x) / 2;
        laid[4 * j + 1] = (f.y + b.y) / 2;
        laid[4 * j + 2] = len > 1e-6 ? (f.x - b.x) / len : 1;
        laid[4 * j + 3] = len > 1e-6 ? (f.y - b.y) / len : 0;
      }
      // Keep each car where it was: if the track now runs the other way, number the cars from the other end
      const p = d.poses;
      if (n === d.n && n > 1) {
        let same = 0;
        let flipped = 0;
        for (let i = 0; i < n; i++) {
          const a = d.order === 1 ? i : n - 1 - i;
          same += gap(laid[4 * a]!, laid[4 * a + 1]!, p[4 * i]!, p[4 * i + 1]!);
          flipped += gap(laid[4 * (n - 1 - a)]!, laid[4 * (n - 1 - a) + 1]!, p[4 * i]!, p[4 * i + 1]!);
        }
        if (flipped < same) d.order = d.order === 1 ? -1 : 1;
      }
      for (let i = 0; i < n; i++) {
        const j = 4 * (d.order === 1 ? i : n - 1 - i);
        let ux = laid[j + 2]!;
        let uy = laid[j + 3]!;
        if (i < d.n) {
          if (gap(laid[j]!, laid[j + 1]!, p[4 * i]!, p[4 * i + 1]!) > reach) {
            ghostCar(d, i);
            d.carA[i] = 0;
          }
          if (ux * p[4 * i + 2]! + uy * p[4 * i + 3]! < 0) {
            ux = -ux; // facing the same way as before, so its riders don't swap round
            uy = -uy;
          }
        } else d.carA[i] = d.n === 0 ? 1 : 0; // a new train fades in as a whole; a new carriage on its own
        p[4 * i] = laid[j]!;
        p[4 * i + 1] = laid[j + 1]!;
        p[4 * i + 2] = ux;
        p[4 * i + 3] = uy;
      }
      for (let i = n; i < d.n; i++) ghostCar(d, i); // a carriage taken off
      d.n = n;

      // The leading car: the one furthest along the way it travels. While its headlight dims at a stop, it stays.
      if (!cone || d.light.target === 1 || d.light.value < 0.01 || d.lead < 0 || d.lead >= n) {
        const h = t.detour ? 1 : t.dir; // which way it travels along the track
        const j = h === 1 ? 0 : n - 1;
        d.lead = d.order === 1 ? j : n - 1 - j;
        d.fx = h * laid[4 * j + 2]!;
        d.fy = h * laid[4 * j + 3]!;
      }
    }
    for (const [id, d] of drawn)
      if (d.seen !== frame) {
        drawn.delete(id); // back to the depot
        d.fade.target = 0;
        d.light.target = 0;
        if (d.n > 0) ghosts.push(d);
      }

    for (let i = ghosts.length - 1; i >= 0; i--) {
      const gh = ghosts[i]!;
      gh.light.step(dt, motion);
      if (gh.fade.step(dt, motion) < 0.01) ghosts.splice(i, 1);
    }
    for (const d of drawn.values()) {
      d.fade.step(dt, motion);
      d.light.step(dt, motion);
      for (let i = 0; i < d.n; i++) d.carA[i]! += (1 - d.carA[i]!) * fadeStep;
    }

    // Draw: ghosts under trains; the headlights under every car, then the cars, then the riders
    const m = ctx.getTransform();
    const place = (x: number, y: number, ux: number, uy: number, k: number) =>
      ctx.setTransform(
        k * (m.a * ux + m.c * uy),
        k * (m.b * ux + m.d * uy),
        k * (m.c * ux - m.a * uy),
        k * (m.d * ux - m.b * uy),
        m.a * x + m.c * y + m.e,
        m.b * x + m.d * y + m.f,
      );
    const alphaOf = (d: Drawn) => d.fade.value * (d.line === null ? 1 : dims.get(d.line).value);

    const lights = (d: Drawn) => {
      if (d.lead < 0) return;
      const a = alphaOf(d) * d.carA[d.lead]!;
      const lit = a * d.light.value;
      const p = d.poses;
      place(p[4 * d.lead]!, p[4 * d.lead + 1]!, d.fx, d.fy, 1);
      ctx.beginPath();
      if (cone && lit >= 0.01) {
        ctx.globalAlpha = lit;
        ctx.fillStyle = cones[d.slot]!;
        ctx.moveTo(HALF, 0);
        ctx.arc(HALF, 0, CONE_LENGTH, -CONE_HALF, CONE_HALF);
        ctx.closePath();
        ctx.fill();
      } else if (!cone && a >= 0.01) {
        // A dot in station ink, just ahead on the line (in the line's colour it would vanish there)
        ctx.globalAlpha = a;
        ctx.fillStyle = ink;
        ctx.arc(HALF + DOT_GAP + DOT_R, 0, DOT_R, 0, TAU);
        ctx.fill();
      }
    };
    const cars = (d: Drawn) => {
      const a = alphaOf(d);
      if (a < 0.01) return;
      const p = d.poses;
      ctx.fillStyle = colours[d.slot]!;
      ctx.strokeStyle = land;
      ctx.lineWidth = NOSE_OUTLINE;
      for (let i = 0; i < d.n; i++) {
        ctx.globalAlpha = a * d.carA[i]!;
        if (ctx.globalAlpha < 0.01) continue;
        const ux = p[4 * i + 2]!;
        const uy = p[4 * i + 3]!;
        ctx.beginPath();
        if (d.bullet) {
          const s = ux * d.fx + uy * d.fy < 0 ? -1 : 1; // nose first
          place(p[4 * i]!, p[4 * i + 1]!, s * ux, s * uy, 1);
          const h = CAR_WIDTH / 2;
          ctx.moveTo(NOSE_TIP, 0);
          ctx.quadraticCurveTo(HALF - 2, -h, NOSE_START, -h);
          ctx.arc(-HALF + h, 0, h, -TAU / 4, TAU / 4, true);
          ctx.lineTo(NOSE_START, h);
          ctx.quadraticCurveTo(HALF - 2, h, NOSE_TIP, 0);
        } else {
          place(p[4 * i]!, p[4 * i + 1]!, ux, uy, 1);
          ctx.roundRect(-HALF, -CAR_WIDTH / 2, CAR_LENGTH, CAR_WIDTH, CAR_WIDTH / 2);
        }
        ctx.fill();
        if (d.bullet) ctx.stroke(); // an outline in --land, so the nose stands off its own line
      }
    };

    for (const d of ghosts) lights(d);
    for (const d of drawn.values()) lights(d);
    for (const d of ghosts) cars(d);
    for (const d of drawn.values()) cars(d);

    // Riders, upright whichever way the car faces, so a triangle never reads as a chevron
    ctx.fillStyle = land;
    for (const t of world.trains) {
      const d = drawn.get(t.id)!;
      const a = alphaOf(d);
      if (a < 0.01 || !t.riders.length) continue;
      const p = d.poses;
      for (let i = 0; i < d.n; i++) {
        const first = i * PER_CAR;
        const count = Math.min(PER_CAR, t.riders.length - first);
        if (count <= 0) break;
        ctx.globalAlpha = a * d.carA[i]!;
        const ux = p[4 * i + 2]!;
        const uy = p[4 * i + 3]!;
        for (let j = 0; j < count; j++) {
          const row = count > 3 ? (j < 3 ? -1 : 1) : 0;
          const inRow = row === 1 ? count - 3 : Math.min(3, count);
          const along = ((j % 3) - (inRow - 1) / 2) * RIDER_ALONG;
          const across = row * RIDER_ACROSS;
          const x = p[4 * i]! + ux * along - uy * across;
          const y = p[4 * i + 1]! + uy * along + ux * across;
          fillGlyph(ctx, m, t.riders[first + j]!.dest, x, y, RIDER_SIZE);
        }
      }
    }
    ctx.setTransform(m);
    dims.sweep();
  };
};
