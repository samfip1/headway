// Edge indicators (CANVAS-009, tech spec §7.11): every crowding station outside the part of the view the HUD leaves
// clear gets a pointer at the edge of that part. Its position is the station projected onto the screen edge along
// the line from the view's centre, then clamped inside the HUD insets, so it never sits under an island. It is a
// plate with a tip towards the station, holding the station's symbol inside a small copy of its crowding arc; it
// grows with the timer and pulses like the arc (a static second ring under reduced motion or in High Contrast). Indicators that would
// stack slide apart along the edge, and the most urgent is drawn on top. Tapping one centres its station (GameScreen); input finds them in `view.chevrons` (hit.ts).
import type { Id, Station } from '@/sim/types';
import type { LayerFactory } from '../renderer';
import { drawSymbol } from '../symbols';
import { type CanvasTheme, css } from '../theme';
import { crowdTone, pulse } from './crowding';

/** One drawn indicator, CSS px: its plate's centre and radius, and the station it points at. */
export interface Chevron {
  station: Id;
  x: number;
  y: number;
  r: number;
}

/** Plate radius at an empty and a full timer, CSS px. */
export const PLATE_MIN = 11;
export const PLATE_MAX = 16;
/** The tip reaches this far past the plate, as a share of its radius. */
const TIP = 0.6;
const TIP_ANGLE = Math.acos(1 / (1 + TIP)); // where the tip's sides meet the plate tangentially
/** Kept clear between an indicator and the insets, and between two indicators, CSS px. */
const MARGIN = 6;
const SPACING = 6;
const ARC = 0.72; // the small arc's radius, as a share of the plate's
const SYMBOL = 1.1; // the symbol's box, as a share of the plate's radius
const GLOW = 0.3;
const TAU = 2 * Math.PI;
const TOP = -Math.PI / 2;

const clampTo = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Where the indicator for screen point (px, py) goes in a `w` × `h` view: projected from the centre onto the view's
 * edge, then clamped into the box [x0, x1] × [y0, y1].
 */
export function edgePoint(
  px: number,
  py: number,
  w: number,
  h: number,
  box: { x0: number; y0: number; x1: number; y1: number },
  out: { x: number; y: number },
): { x: number; y: number } {
  const dx = px - w / 2;
  const dy = py - h / 2;
  const k = Math.min(dx ? w / 2 / Math.abs(dx) : Infinity, dy ? h / 2 / Math.abs(dy) : Infinity);
  out.x = clampTo(w / 2 + dx * k, box.x0, box.x1);
  out.y = clampTo(h / 2 + dy * k, box.y0, box.y1);
  return out;
}

export const edgeIndicators: LayerFactory = () => {
  let forTheme: CanvasTheme | null = null;
  const colour = { 'text-2': '', warning: '', danger: '' };
  const track = { ...colour };
  let plate = '';
  let land = '';
  let ink = '';
  const pool: Chevron[] = [];
  const crowdOf = new Map<Id, Station>();
  const at = { x: 0, y: 0 };
  const box = { x0: 0, y0: 0, x1: 0, y1: 0 };

  return (ctx, world, view, theme, t) => {
    if (theme !== forTheme) {
      for (const k of ['text-2', 'warning', 'danger'] as const) {
        colour[k] = css(theme[k]);
        track[k] = css(theme[k], 0.25);
      }
      plate = css(theme['surface-1']);
      land = css(theme.land);
      ink = css(theme['text-1']);
      forTheme = theme;
    }
    const { camera, insets, motion } = view;
    const { w, h } = camera;
    const out = view.chevrons;
    out.length = 0;
    crowdOf.clear();
    for (const s of world.stations) {
      if (s.crowd <= 0) continue;
      camera.worldToScreen(s.pos, at);
      if (at.x >= insets.left && at.x <= w - insets.right && at.y >= insets.top && at.y <= h - insets.bottom)
        continue;
      const r = PLATE_MIN + (PLATE_MAX - PLATE_MIN) * Math.min(1, s.crowd);
      const m = r * (1 + TIP) + MARGIN;
      box.x0 = insets.left + m;
      box.y0 = insets.top + m;
      box.x1 = w - insets.right - m;
      box.y1 = h - insets.bottom - m;
      const c = (pool[out.length] ??= { station: 0, x: 0, y: 0, r: 0 });
      edgePoint(at.x, at.y, w, h, box, c);
      c.station = s.id;
      c.r = r;
      out.push(c);
      crowdOf.set(s.id, s);
    }
    out.sort((a, b) => crowdOf.get(a.station)!.crowd - crowdOf.get(b.station)!.crowd);
    // Stations behind the same stretch of edge would stack, worst of all in a corner. From the most urgent down, slide
    // each along its edge towards the middle until it is clear of those already placed.
    for (let i = out.length - 2; i >= 0; i--) {
      const c = out[i]!;
      const side = Math.abs(c.x - w / 2) / w > Math.abs(c.y - h / 2) / h; // on the left or right edge
      let moves = out.length; // bounded: past the middle the direction flips, and it could go back and forth
      for (let j = i + 1; j < out.length && moves > 0; j++) {
        const o = out[j]!;
        const gap = o.r + c.r + SPACING;
        if ((o.x - c.x) ** 2 + (o.y - c.y) ** 2 >= gap * gap) continue;
        if (side) c.y = o.y + (c.y < h / 2 ? gap : -gap);
        else c.x = o.x + (c.x < w / 2 ? gap : -gap);
        moves--;
        j = i; // moved: check against every placed one again
      }
    }

    ctx.lineJoin = 'round';
    for (const c of out) {
      const s = crowdOf.get(c.station)!;
      const tone = crowdTone(s.crowd);
      const danger = tone === 'danger';
      camera.worldToScreen(s.pos, at);
      const len = Math.hypot(at.x - c.x, at.y - c.y) || 1;
      const ux = (at.x - c.x) / len;
      const uy = (at.y - c.y) / len;
      const { x, y, r } = c;

      ctx.fillStyle = colour[tone];
      ctx.strokeStyle = colour[tone];
      if (motion === 'full' && theme.lineGlow > 0) {
        ctx.globalAlpha = GLOW * pulse(s.crowd, t);
        ctx.beginPath();
        ctx.arc(x, y, r * 1.45, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
      } else {
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, r + 3.5, 0, TAU);
        ctx.stroke();
      }
      // The plate and its tip, drawn with +x towards the station.
      ctx.save();
      ctx.transform(ux, uy, -uy, ux, x, y);
      ctx.beginPath();
      ctx.moveTo(r * (1 + TIP), 0);
      ctx.arc(0, 0, r, TIP_ANGLE, -TIP_ANGLE);
      ctx.closePath();
      ctx.fillStyle = plate;
      ctx.fill();
      ctx.lineWidth = danger ? 3 : 2;
      ctx.stroke();
      ctx.restore();
      // The station inside its arc, upright.
      ctx.lineWidth = 2;
      ctx.strokeStyle = track[tone];
      ctx.beginPath();
      ctx.arc(x, y, r * ARC, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = colour[tone];
      ctx.beginPath();
      ctx.arc(x, y, r * ARC, TOP, TOP + TAU * Math.min(1, s.crowd));
      ctx.stroke();
      ctx.fillStyle = land;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.5;
      drawSymbol(ctx, s.symbol, x, y, r * SYMBOL);
    }
  };
};
