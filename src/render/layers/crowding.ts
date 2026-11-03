// Crowding (CANVAS-009, design spec §8): round each station whose timer runs, an arc from 12 o'clock that grows
// clockwise with the timer over a faint track, outside the station's outline or ring. Its colour and width follow
// the alert chip's levels (D-82): --text-2, --warning from 50 %, then --danger and 3 → 5 units wide from 80 %, so
// the state shows in length and width, not only colour. A glow on the arc pulses every 1.2 s, then every 0.5 s
// from 80 %. Under reduced motion, or in a theme with no glow (High Contrast), there is no pulse: a thin second arc
// runs outside the first instead.
import { CROWD_PULSE_S, CROWD_WARN_LEVELS } from '@/content/balance';
import type { Station } from '@/sim/types';
import type { LayerFactory } from '../renderer';
import { type CanvasTheme, css } from '../theme';
import { STATION_MIN_PX, STATION_SIZE, stationReach } from './stations';

const [WARN, DANGER] = CROWD_WARN_LEVELS;
const TAU = 2 * Math.PI;
const TOP = -Math.PI / 2;
/** World units at the station base size (18), scaled with it: gap to the station's reach, arc widths. */
const GAP = 2;
const WIDTH = 3;
const WIDTH_DANGER = 5;
/** Reduced motion's second arc: its gap from the first, and its width. */
const DOUBLE_GAP = 1.5;
const DOUBLE_WIDTH = 1.5;
/** How far out past the station's reach the crowding drawing can go. The queue starts past it (passengers.ts). */
const BAND = GAP + WIDTH_DANGER + DOUBLE_GAP + DOUBLE_WIDTH;
const TRACK_ALPHA = 0.25;
const GLOW_WIDTH = 2.6;
const GLOW_ALPHA = 0.35;

export type CrowdTone = 'text-2' | 'warning' | 'danger';
export const crowdTone = (crowd: number): CrowdTone =>
  crowd >= DANGER ? 'danger' : crowd >= WARN ? 'warning' : 'text-2';

/** How far out a station's drawing reaches at a size, its crowding arc included while the timer runs. */
export function crowdReach(s: Station, size: number): number {
  return stationReach(s, size) + (s.crowd > 0 ? (BAND * size) / STATION_SIZE : 0);
}

/** The arc's glow, 0–1, `t` seconds in: a smooth rise and fall once a period. */
export const pulse = (crowd: number, t: number): number =>
  0.5 - 0.5 * Math.cos((TAU * t) / (crowd >= DANGER ? CROWD_PULSE_S.danger : CROWD_PULSE_S.calm));

export const crowding: LayerFactory = () => {
  let forTheme: CanvasTheme | null = null;
  const colour = { 'text-2': '', warning: '', danger: '' };
  const track = { ...colour };

  return (ctx, world, { camera, motion }, theme, t) => {
    if (theme !== forTheme) {
      for (const k of ['text-2', 'warning', 'danger'] as const) {
        colour[k] = css(theme[k]);
        track[k] = css(theme[k], TRACK_ALPHA);
      }
      forTheme = theme;
    }
    const base = Math.max(STATION_SIZE, STATION_MIN_PX / camera.zoom);
    const u = base / STATION_SIZE;
    const reach = base * 2; // past the furthest the drawing reaches from a station's centre
    const x0 = camera.x - camera.w / (2 * camera.zoom) - reach;
    const x1 = camera.x + camera.w / (2 * camera.zoom) + reach;
    const y0 = camera.y - camera.h / (2 * camera.zoom) - reach;
    const y1 = camera.y + camera.h / (2 * camera.zoom) + reach;
    ctx.lineCap = 'butt';

    for (const s of world.stations) {
      const { crowd } = s;
      const { x, y } = s.pos;
      if (crowd <= 0 || x < x0 || x > x1 || y < y0 || y > y1) continue;
      const tone = crowdTone(crowd);
      const w = (crowd >= DANGER ? WIDTH_DANGER : WIDTH) * u;
      const r = stationReach(s, base) + GAP * u + w / 2;
      const end = TOP + TAU * Math.min(1, crowd);

      ctx.lineWidth = w;
      ctx.strokeStyle = track[tone];
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.stroke();
      if (motion === 'full' && theme.lineGlow > 0) {
        ctx.globalAlpha = GLOW_ALPHA * pulse(crowd, t);
        ctx.lineWidth = w * GLOW_WIDTH;
        ctx.strokeStyle = colour[tone];
        ctx.beginPath();
        ctx.arc(x, y, r, TOP, end);
        ctx.stroke();
        ctx.globalAlpha = 1;
      } else {
        ctx.lineWidth = DOUBLE_WIDTH * u;
        ctx.strokeStyle = colour[tone];
        ctx.beginPath();
        ctx.arc(x, y, r + w / 2 + (DOUBLE_GAP + DOUBLE_WIDTH / 2) * u, TOP, end);
        ctx.stroke();
      }
      ctx.lineWidth = w;
      ctx.strokeStyle = colour[tone];
      ctx.beginPath();
      ctx.arc(x, y, r, TOP, end);
      ctx.stroke();
    }
  };
};
