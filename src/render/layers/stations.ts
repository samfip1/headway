// Stations (CANVAS-005, design spec §8): each station's symbol filled with --land and outlined in --text-1; a
// second, fainter outline round landmarks; a ring round interchanges, with a tick inside it per station's worth of
// capacity (three: ×3, STATION-003); a soft glow under a hovering pointer and an
// accent halo round the selected station. The base size is 18 world units, never under 12 CSS px on screen, and
// the outline scales with it (`--station-stroke` units at 18: 3, or 4 in High Contrast), so a symbol looks the same
// at every size.
//
// New stations pop in, overshooting through a two-step scale (to 1.15, then back to 1, both at k 14); the glow and
// the halo fade at k 18 (design spec §7). Under reduced motion all of it snaps. Nothing is allocated per station
// per frame: channels are made once per station, and colours once per theme. Stations off screen still step their
// channels (so a pop-in isn't replayed when one scrolls into view) but aren't drawn.
import { CHASE_K, INTERCHANGE_CAPACITY, STATION_CAPACITY } from '@/content/balance';
import { LANDMARKS } from '@/sim/city';
import type { Station, Symbol } from '@/sim/types';
import { ChannelMap } from '../channel';
import type { LayerFactory } from '../renderer';
import { BOX, drawSymbol } from '../symbols';
import { type CanvasTheme, css } from '../theme';

/** Base size, world units: the residential circle's diameter, which the other symbols are sized against. */
export const STATION_SIZE = 18;
/** The smallest a station is drawn, CSS px. */
export const STATION_MIN_PX = 12;
/** The symbol box for a size: the circle is 20 units of the 24-unit box (symbols.ts). */
const BOX_PER_SIZE = BOX / 20;
const POP_OVER = 1.15;
/** Landmark outer outline: its size against the symbol (a gap of half an outline on a circle), and its width. */
const LANDMARK_OUT = 1.4;
const LANDMARK_WIDTH = 0.5;
/** Interchange ring: 6 units out from the symbol, or from a landmark's outline, at the base size; half-strength ink. */
const INTERCHANGE_OUT = 6 / STATION_SIZE;
const TAU = 2 * Math.PI;
/** Capacity ticks: 2 units long, pointing in from the ring, evenly spaced from 6 o'clock (clear of the crowding arc
 * that starts at 12). Unit vectors, y down. */
const TICK_LEN = 2 / STATION_SIZE;
const TICK_COUNT = INTERCHANGE_CAPACITY / STATION_CAPACITY;
const TICKS = Array.from({ length: TICK_COUNT }, (_, i) => {
  const a = Math.PI + (TAU * i) / TICK_COUNT;
  return { x: Math.sin(a), y: -Math.cos(a) };
});
const GLOW_R = 0.85;
const GLOW_ALPHA = 0.16;
const HALO_R = 0.8;
const HALO_PX = 2;

const LANDMARK: ReadonlySet<Symbol> = new Set(LANDMARKS);
const withAlpha = (c: CanvasTheme['text-1'], a: number) => css({ ...c, a: c.a * a });

/** How far out a station is drawn at a size: the symbol, a landmark's outline, then an interchange's ring. The queue
 * (passengers.ts) starts past it. */
export function stationReach(s: Station, size: number): number {
  const r = LANDMARK.has(s.symbol) ? (size / 2) * LANDMARK_OUT : size / 2;
  return s.interchange ? r + size * INTERCHANGE_OUT : r;
}

export const stations: LayerFactory = () => {
  const pops = new ChannelMap<number>(CHASE_K.enter);
  const glows = new ChannelMap<number>(CHASE_K.emphasis);
  const halos = new ChannelMap<number>(CHASE_K.emphasis);
  let forTheme: CanvasTheme | null = null;
  let land = '';
  let ink = '';
  let ink40 = '';
  let ink50 = '';
  let accent = '';

  return (ctx, world, { camera, dt, motion, hover, selected }, theme) => {
    if (theme !== forTheme) {
      land = css(theme.land);
      ink = css(theme['text-1']);
      ink40 = withAlpha(theme['text-1'], 0.4);
      ink50 = withAlpha(theme['text-1'], 0.5);
      accent = css(theme.accent);
      forTheme = theme;
    }
    const base = Math.max(STATION_SIZE, STATION_MIN_PX / camera.zoom);
    ctx.lineJoin = 'round';
    const reach = base * POP_OVER * 1.2; // past the furthest any drawing reaches from a station's centre
    const x0 = camera.x - camera.w / (2 * camera.zoom) - reach;
    const x1 = camera.x + camera.w / (2 * camera.zoom) + reach;
    const y0 = camera.y - camera.h / (2 * camera.zoom) - reach;
    const y1 = camera.y + camera.h / (2 * camera.zoom) + reach;

    for (const s of world.stations) {
      const pop = pops.get(s.id);
      if (pop.target === 0) pop.target = motion === 'reduced' ? 1 : POP_OVER; // just appeared
      const scale = pop.step(dt, motion);
      if (pop.target === POP_OVER && scale > POP_OVER - 0.02) pop.target = 1;
      const glow = glows.get(s.id);
      glow.target = s.id === hover ? 1 : 0;
      const g = glow.step(dt, motion);
      const halo = halos.get(s.id);
      halo.target = s.id === selected ? 1 : 0;
      const h = halo.step(dt, motion);

      const { x, y } = s.pos;
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      const size = base * scale;
      const lw = (size * theme.stationStroke) / STATION_SIZE;

      if (g > 0.01) {
        ctx.globalAlpha = GLOW_ALPHA * g;
        ctx.fillStyle = ink;
        ctx.beginPath();
        ctx.arc(x, y, size * GLOW_R, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      if (h > 0.01) {
        ctx.globalAlpha = h;
        ctx.strokeStyle = accent;
        ctx.lineWidth = HALO_PX / camera.zoom;
        ctx.beginPath();
        ctx.arc(x, y, size * HALO_R, 0, TAU);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if (s.interchange) {
        ctx.strokeStyle = ink50;
        ctx.lineWidth = lw * LANDMARK_WIDTH;
        const r = stationReach(s, size);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        for (const t of TICKS) {
          ctx.moveTo(x + t.x * r, y + t.y * r);
          ctx.lineTo(x + t.x * (r - size * TICK_LEN), y + t.y * (r - size * TICK_LEN));
        }
        ctx.stroke();
      }
      ctx.fillStyle = land;
      if (LANDMARK.has(s.symbol)) {
        ctx.strokeStyle = ink40;
        ctx.lineWidth = lw * LANDMARK_WIDTH;
        drawSymbol(ctx, s.symbol, x, y, size * LANDMARK_OUT * BOX_PER_SIZE);
      }
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw;
      drawSymbol(ctx, s.symbol, x, y, size * BOX_PER_SIZE);
    }
    pops.sweep();
    glows.sweep();
    halos.sweep();
  };
};
