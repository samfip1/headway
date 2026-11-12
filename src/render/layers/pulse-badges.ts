// Pulse station stress (PULSE-003, product spec F1). With Pulse on, each station with passengers waiting gets a
// wait badge above it: the count on a --land disc, and round it an --info arc that fills clockwise from 12 o'clock
// as the mean wait (the sampler's rolling average) nears PULSE_WAIT_FULL_S. Below the zoom where the queue turns
// into a count (passengers.ts) there are no badges: held to a readable size they would bury a phone's whole-city
// view, and the queue's own count is there. The three stations the sampler ranks most stressed get
// a ring just outside their crowding arc, with a filled diamond at 10:30 carrying the rank, 1 to 3: a diamond, so
// it can't be taken for a queue's count pill or a station. Count, arc length and rank all read without colour. It ranks and shows; it never suggests. Fades in and out over --dur-fade.
import { PULSE_WAIT_FULL_S } from '@/content/balance';
import type { Station } from '@/sim/types';
import type { LayerFactory } from '../renderer';
import { type CanvasTheme, css } from '../theme';
import { crowdReach } from './crowding';
import { BADGE_ZOOM } from './passengers';
import { STATION_MIN_PX, STATION_SIZE } from './stations';

const TAU = 2 * Math.PI;
const TOP = -Math.PI / 2;
/** Numerals, world units, never under this many CSS px. Badge and tag sizes follow the numeral. */
const TEXT = 9;
const TEXT_MIN_PX = 9;
/** Against the numeral: the badge disc's radius, its arc's width, the gap under the badge. */
const BADGE_R = 0.8;
const ARC = 0.18;
const BADGE_GAP = 0.3;
/** Against the station base size: the ring's gap from the crowding arc and its width. */
const RING_GAP = 1.25 / STATION_SIZE;
const RING = 1.5 / STATION_SIZE;
/** The tag diamond's half-diagonal against the numeral; it sits on the ring at 10:30. */
const TAG_R = 1;
const PLATE_ALPHA = 0.85;
const TRACK_ALPHA = 0.25;
const FONT = '"Overpass Variable", system-ui, sans-serif';

/** The bottleneck ring's radius round a station at base size `size`. Its tag sits on it at 10:30. */
export const ringRadius = (s: Station, size: number): number =>
  crowdReach(s, size) + size * (RING_GAP + RING / 2);

export const pulseBadges: LayerFactory = () => {
  let shown = 0; // opacity, 0–1
  let forTheme: CanvasTheme | null = null;
  let ink = '';
  let ink2 = '';
  let plate = '';
  let land = '';
  let info = '';
  let track = '';

  return (ctx, world, { camera, dt, pulse }, theme) => {
    const step = theme.fade > 0 ? dt / theme.fade : 1;
    shown = Math.min(1, Math.max(0, shown + (pulse.on ? step : -step)));
    if (shown === 0) return;
    if (theme !== forTheme) {
      ink = css(theme['text-1']);
      ink2 = css(theme['text-2']);
      plate = css(theme.land, PLATE_ALPHA);
      land = css(theme.land);
      info = css(theme.info);
      track = css(theme.info, TRACK_ALPHA);
      forTheme = theme;
    }
    const { sampler } = pulse;
    const zoom = camera.zoom;
    const base = Math.max(STATION_SIZE, STATION_MIN_PX / zoom);
    const text = Math.max(TEXT, TEXT_MIN_PX / zoom);
    const badges = zoom >= BADGE_ZOOM;
    const reach = base * 2 + text * 3; // past the furthest the drawing reaches from a station's centre
    const x0 = camera.x - camera.w / (2 * zoom) - reach;
    const x1 = camera.x + camera.w / (2 * zoom) + reach;
    const y0 = camera.y - camera.h / (2 * zoom) - reach;
    const y1 = camera.y + camera.h / (2 * zoom) + reach;
    ctx.globalAlpha = shown;
    ctx.lineCap = 'butt';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${text}px ${FONT}`;

    for (let i = 0; i < world.stations.length; i++) {
      const s = world.stations[i]!;
      const n = s.waiting.length;
      const rank = sampler.stressed.indexOf(s.id);
      const { x, y } = s.pos;
      if (((!n || !badges) && rank < 0) || x < x0 || x > x1 || y < y0 || y > y1) continue;
      const cr = crowdReach(s, base);

      if (n && badges) {
        const r = text * BADGE_R;
        const w = text * ARC;
        const by = y - cr - text * BADGE_GAP - r - w;
        const age = sampler.stationIds[i] === s.id ? sampler.age[i]! : 0;
        const full = Math.min(1, age / PULSE_WAIT_FULL_S);
        ctx.fillStyle = plate;
        ctx.beginPath();
        ctx.arc(x, by, r, 0, TAU);
        ctx.fill();
        ctx.lineWidth = w;
        ctx.strokeStyle = track;
        ctx.beginPath();
        ctx.arc(x, by, r + w / 2, 0, TAU);
        ctx.stroke();
        if (full > 0) {
          ctx.strokeStyle = info;
          ctx.beginPath();
          ctx.arc(x, by, r + w / 2, TOP, TOP + TAU * full);
          ctx.stroke();
        }
        ctx.fillStyle = ink2;
        ctx.fillText(String(n), x, by + text * 0.06);
      }

      if (rank >= 0) {
        ctx.lineWidth = base * RING;
        ctx.strokeStyle = ink;
        ctx.beginPath();
        const r = ringRadius(s, base);
        ctx.arc(x, y, r, 0, TAU);
        ctx.stroke();
        const tx = x - r * Math.SQRT1_2;
        const ty = y - r * Math.SQRT1_2;
        const d = text * TAG_R;
        ctx.fillStyle = ink;
        ctx.beginPath();
        ctx.moveTo(tx, ty - d);
        ctx.lineTo(tx + d, ty);
        ctx.lineTo(tx, ty + d);
        ctx.lineTo(tx - d, ty);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = land;
        ctx.fillText(String(rank + 1), tx, ty + text * 0.06);
      }
    }
  };
};
