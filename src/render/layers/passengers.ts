// Waiting passengers (CANVAS-008, design spec §8): each one's destination glyph in --text-1, in rows of 6 beside its
// station, on the right (on the left near the map's right edge). The shapes alone tell the destinations apart.
// Passengers past the station's capacity are drawn in --danger on a danger plate, so overflow shows without colour
// too. A new passenger pops in (k 14). Below zoom 0.5 the glyphs would be too small to read, so each queue becomes
// a count badge, danger when overflowing.
//
// Boarding and alighting fly the glyphs between the queue and the train standing at the station (150 ms, eased
// out), under the trains so a boarding glyph goes into its train. They come from the frame's `boarded` and
// `alighted` events. Glyphs landing in a queue are held back from it until they arrive. Under reduced motion there
// are no flies and no pops.
import { CHASE_K, FX_S } from '@/content/balance';
import { capacityOf } from '@/sim/queues';
import type { Id, Station, World } from '@/sim/types';
import type { LayerFactory } from '../renderer';
import { fillGlyph } from '../symbols';
import { type CanvasTheme, css } from '../theme';
import { Pool } from './fx';
import { crowdReach } from './crowding';
import { STATION_MIN_PX, STATION_SIZE } from './stations';

/** A glyph, world units, never under this many CSS px; the queue's pitch against the glyph; glyphs to a row. */
export const GLYPH = 6;
const GLYPH_MIN_PX = 6;
const PITCH = 1.25;
export const PER_ROW = 6;
/** Under this zoom a queue is a count badge. */
export const BADGE_ZOOM = 0.5;
/** Between the station's outermost outline or ring (its crowding arc while that runs) and the queue. */
const GAP = 4;
const PLATE_ALPHA = 0.22;
/** Badge numeral: size in world units, never under this many CSS px. */
const BADGE_SIZE = 11;
const BADGE_MIN_PX = 10;
const FONT = '"Overpass Variable", system-ui, sans-serif';

/** Where a station's queue goes this frame: its side, how far out it starts, and its pitch. */
interface Queue {
  side: 1 | -1;
  start: number;
  pitch: number;
}

/** The middle of slot `k` of a station's queue, into `out`. */
function slot(s: Station, q: Queue, size: number, k: number, out: { x: number; y: number }) {
  out.x = s.pos.x + q.side * (q.start + size / 2 + (k % PER_ROW) * q.pitch);
  out.y = s.pos.y + Math.floor(k / PER_ROW) * q.pitch; // the first row level with the station, more below
  return out;
}

const stationOf = (w: Readonly<World>, id: Id) => w.stations.find((s) => s.id === id);

export const passengers: LayerFactory = () => {
  const flies = new Pool();
  /** Where each passenger was drawn last frame, by id: the slot a boarding fly leaves from. */
  const drawnAt = new Map<Id, number>();
  /** Passengers still popping in, by id: how far (0–1). */
  const pops = new Map<Id, number>();
  /** Glyphs in the air into each station's queue: that many at its front are held back until they land. */
  const landing = new Map<Id, number>();
  /** This frame's landing glyphs so far, by station: several events at one station fill the front in turn. */
  const fresh = new Map<Id, number>();
  const countLanding = () => {
    landing.clear();
    for (let i = 0; i < flies.n; i++) {
      const p = flies.items[i]!;
      if (p.landing) landing.set(p.station, (landing.get(p.station) ?? 0) + 1);
    }
  };
  let newest = Infinity; // the highest id seen: anything above it is new
  let forWorld: Readonly<World> | null = null;
  let forTheme: CanvasTheme | null = null;
  let ink = '';
  let danger = '';
  let plate = '';
  let land = '';
  const q: Queue = { side: 1, start: 0, pitch: 0 };
  const at = { x: 0, y: 0 };

  return (ctx, world, { camera, dt, motion, events }, theme) => {
    if (world !== forWorld) {
      flies.n = 0;
      pops.clear();
      newest = world.nextId - 1; // what is already waiting doesn't pop in
      forWorld = world;
    }
    if (theme !== forTheme) {
      ink = css(theme['text-1']);
      danger = css(theme.danger);
      plate = css(theme.danger, PLATE_ALPHA);
      land = css(theme.land);
      forTheme = theme;
    }
    const zoom = camera.zoom;
    const base = Math.max(STATION_SIZE, STATION_MIN_PX / zoom);
    const size = Math.max(GLYPH, GLYPH_MIN_PX / zoom);
    q.pitch = size * PITCH;
    const glyphs = zoom >= BADGE_ZOOM;
    const animate = motion === 'full' && glyphs;
    const layout = (s: Station) => {
      q.start = crowdReach(s, base) + GAP;
      q.side = s.pos.x + q.start + PER_ROW * q.pitch > world.city.bounds.w ? -1 : 1;
      return q;
    };

    // New flies from this frame's events. Riders getting off go to the front of the queue (D-39).
    fresh.clear();
    if (animate)
      for (const e of events) {
        if (e.e !== 'boarded' && e.e !== 'alighted') continue;
        const s = stationOf(world, e.station);
        if (!s) continue;
        layout(s);
        if (e.e === 'boarded') {
          const t = world.trains.find((x) => x.id === e.train);
          if (!t) continue;
          for (let k = 0; k < e.n; k++) {
            const rider = t.riders[t.riders.length - e.n + k];
            const p = rider && flies.add();
            if (!p) break;
            slot(s, q, size, drawnAt.get(rider.id) ?? k, at);
            Object.assign(p, {
              x0: at.x,
              y0: at.y,
              x1: s.pos.x,
              y1: s.pos.y,
              glyph: rider.dest,
              station: s.id,
            });
            p.landing = false;
          }
        } else {
          const from = fresh.get(s.id) ?? 0;
          for (let k = from; k < from + e.n; k++) {
            const rider = s.waiting[k];
            const p = rider && flies.add();
            if (!p) break;
            slot(s, q, size, k, at);
            Object.assign(p, {
              x0: s.pos.x,
              y0: s.pos.y,
              x1: at.x,
              y1: at.y,
              glyph: rider.dest,
              station: s.id,
            });
            p.landing = true;
          }
          fresh.set(s.id, from + e.n);
        }
      }
    flies.age(dt, FX_S.fly);
    if (!animate) flies.n = 0;
    countLanding();

    // Pops: passengers newer than any seen before
    const popStep = 1 - Math.exp(-CHASE_K.enter * dt);
    for (const [id, v] of pops) {
      const next = v + (1 - v) * popStep;
      if (next > 0.99) pops.delete(id);
      else pops.set(id, next);
    }

    const m = ctx.getTransform();
    const reach = base + PER_ROW * q.pitch * 1.5;
    const x0 = camera.x - camera.w / (2 * zoom) - reach;
    const x1 = camera.x + camera.w / (2 * zoom) + reach;
    const y0 = camera.y - camera.h / (2 * zoom) - reach;
    const y1 = camera.y + camera.h / (2 * zoom) + reach;
    const badge = Math.max(BADGE_SIZE, BADGE_MIN_PX / zoom);
    if (!glyphs) {
      ctx.font = `600 ${badge}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
    }

    drawnAt.clear();
    for (const s of world.stations) {
      const n = s.waiting.length;
      if (animate) for (const p of s.waiting) if (p.id > newest) pops.set(p.id, 0);
      if (!n) continue;
      const { x, y } = s.pos;
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      layout(s);
      const cap = capacityOf(s);
      const over = n > cap;

      if (!glyphs) {
        // A pill with the count, beside the station: ink, or danger when overflowing; the numeral in --land
        const label = String(n);
        const h = badge * 1.35;
        const w = Math.max(h, ctx.measureText(label).width + h * 0.6);
        const cx = x + q.side * (q.start + w / 2);
        ctx.fillStyle = over ? danger : ink;
        ctx.beginPath();
        ctx.roundRect(cx - w / 2, y - h / 2, w, h, h / 2);
        ctx.fill();
        ctx.fillStyle = land;
        ctx.fillText(label, cx, y + badge * 0.06);
        continue;
      }

      const held = landing.get(s.id) ?? 0;
      if (over) {
        // The plate behind the overflow, one rounded strip per row
        const pad = (q.pitch - size) / 2 + 1;
        ctx.fillStyle = plate;
        for (let k = cap; k < n; k += PER_ROW) {
          const inRow = Math.min(PER_ROW, n - k);
          slot(s, q, size, k, at);
          const w = (inRow - 1) * q.pitch + size + 2 * pad;
          const left = q.side === 1 ? at.x - size / 2 - pad : at.x + size / 2 + pad - w;
          ctx.beginPath();
          ctx.roundRect(left, at.y - size / 2 - pad, w, size + 2 * pad, size / 2 + pad);
          ctx.fill();
        }
      }
      for (let k = held; k < n; k++) {
        if (k === held || k === cap) ctx.fillStyle = k < cap ? ink : danger;
        const p = s.waiting[k]!;
        drawnAt.set(p.id, k);
        const pop = pops.size ? (pops.get(p.id) ?? 1) : 1;
        if (pop < 0.01) continue;
        slot(s, q, size, k, at);
        fillGlyph(ctx, m, p.dest, at.x, at.y, size * pop);
      }
      ctx.setTransform(m);
    }
    newest = world.nextId - 1;

    // Flies, eased out
    ctx.fillStyle = ink;
    for (let i = 0; i < flies.n; i++) {
      const p = flies.items[i]!;
      const e = 1 - (1 - p.t / FX_S.fly) ** 3;
      fillGlyph(ctx, m, p.glyph, p.x0 + (p.x1 - p.x0) * e, p.y0 + (p.y1 - p.y0) * e, size);
    }
    ctx.setTransform(m);
  };
};
