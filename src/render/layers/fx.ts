// Effects over everything else on the map (CANVAS-008): a small sparkle where passengers are delivered, and in
// Endless (MODE-003) a few dots drifting off and fading where passengers gave up. Like the
// boarding flies in passengers.ts, it comes from the frame's events, lives in a fixed pool of 200, and runs on real
// time, so it plays out while paused. Under reduced motion there are none.
import { FX_S } from '@/content/balance';
import type { Id, Symbol } from '@/sim/types';
import type { LayerFactory } from '../renderer';
import { type CanvasTheme, css } from '../theme';
import { STATION_MIN_PX, STATION_SIZE } from './stations';

/** A short-lived effect. Which fields mean what is up to the layer that runs it. */
export interface Particle {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Seconds since it started. */
  t: number;
  glyph: Symbol;
  station: Id;
  /** A boarding fly lands in a queue (rather than leaving it). */
  landing: boolean;
}

/** Up to `cap` particles, all made up front: `add` hands out a free one (or null when full), `age` retires them. */
export class Pool {
  readonly items: Particle[];
  n = 0;

  constructor(cap = 200) {
    this.items = Array.from({ length: cap }, () => ({
      x0: 0,
      y0: 0,
      x1: 0,
      y1: 0,
      t: 0,
      glyph: 'res',
      station: 0,
      landing: false,
    }));
  }

  add(): Particle | null {
    if (this.n === this.items.length) return null;
    const p = this.items[this.n++]!;
    p.t = 0;
    return p;
  }

  /** Ages every particle by `dt` seconds and drops those past `life` (the last live one takes the place). */
  age(dt: number, life: number): void {
    const { items } = this;
    for (let i = 0; i < this.n;) {
      const p = items[i]!;
      p.t += dt;
      if (p.t < life) i++;
      else {
        items[i] = items[--this.n]!;
        items[this.n] = p;
      }
    }
  }
}

/** Sparkle: its rays (between the 8 directions lines run in, so none hides under a line), and reach. */
const RAYS = Array.from({ length: 8 }, (_, i) => {
  const a = ((i + 0.5) * Math.PI) / 4;
  return [Math.cos(a), Math.sin(a)] as const;
});
const RAY_WIDTH = 2;
const RAY_MIN_PX = 1.5;

/** Gave up: at most how many dots for one station. */
const GAVE_UP_DOTS = 5;

export const fx: LayerFactory = () => {
  const sparkles = new Pool();
  const leaving = new Pool(60);
  let forTheme: CanvasTheme | null = null;
  let ink = '';
  let faint = '';

  return (ctx, world, { camera, dt, motion, events }, theme) => {
    if (theme !== forTheme) {
      ink = css(theme['text-1']);
      faint = css(theme['text-2']);
      forTheme = theme;
    }
    if (motion === 'full')
      for (const e of events) {
        if (e.e !== 'delivered' && e.e !== 'gaveUp') continue;
        const s = world.stations.find((x) => x.id === e.station);
        if (!s) continue;
        const dots = e.e === 'delivered' ? 1 : Math.min(e.n, GAVE_UP_DOTS);
        for (let i = 0; i < dots; i++) {
          const p = (e.e === 'delivered' ? sparkles : leaving).add();
          if (!p) break;
          p.x0 = s.pos.x;
          p.y0 = s.pos.y;
          [p.x1, p.y1] = RAYS[(i * 3) % RAYS.length]!; // spread round the station
        }
      }
    sparkles.age(dt, FX_S.sparkle);
    leaving.age(dt, FX_S.gaveUp);
    const r = 0.7 * Math.max(STATION_SIZE, STATION_MIN_PX / camera.zoom);

    // Gave up: dots about a queued passenger's size drift out and fade
    ctx.fillStyle = faint;
    for (let i = 0; i < leaving.n; i++) {
      const p = leaving.items[i]!;
      const f = p.t / FX_S.gaveUp;
      const d = r * (1.2 + 1.6 * (1 - (1 - f) ** 2));
      ctx.globalAlpha = 1 - f;
      ctx.beginPath();
      ctx.arc(p.x0 + p.x1 * d, p.y0 + p.y1 * d, r * 0.24, 0, 2 * Math.PI);
      ctx.fill();
    }
    if (!sparkles.n) return;

    // Rays burst out from just past the station's edge and fade
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(RAY_WIDTH, RAY_MIN_PX / camera.zoom);
    ctx.lineCap = 'round';
    for (let i = 0; i < sparkles.n; i++) {
      const p = sparkles.items[i]!;
      const f = p.t / FX_S.sparkle;
      const e = 1 - (1 - f) ** 3; // ease out
      const r0 = r * (0.8 + 0.5 * e);
      const r1 = r * (1.1 + 0.8 * e);
      ctx.globalAlpha = 1 - f;
      ctx.beginPath();
      for (const [ux, uy] of RAYS) {
        ctx.moveTo(p.x0 + ux * r0, p.y0 + uy * r0);
        ctx.lineTo(p.x0 + ux * r1, p.y0 + uy * r1);
      }
      ctx.stroke();
    }
  };
};
