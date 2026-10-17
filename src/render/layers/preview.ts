// The line being drawn or edited (INPUT-003/004, design spec §8 "Drag preview"): its path at 70 % in its colour, a
// dashed rubber band out to the pointer, and a 2 px halo round the station under the pointer. When a step is
// refused all of it turns danger and shakes 4 px (not under reduced motion). A drop from the dock (INPUT-005) gets
// the same halo where it would land: accent, or danger with the shake when it can't go there.
import { FX_S } from '@/content/balance';
import type { LayerFactory } from '../renderer';
import { css } from '../theme';
import { STATION_MIN_PX, STATION_SIZE } from './stations';

const ALPHA = 0.7;
const BAND_DASH = [10, 8]; // CSS px
const HALO_PX = 2;
const HALO_R = 0.8; // of the station size, as the selection halo
const SHAKE_PX = 4;
const SHAKE_HZ = 12;

export const preview: LayerFactory = () => {
  let shakeFrom = -Infinity;
  let wasInvalid = false;
  const dash = [0, 0];
  return (ctx, world, { camera, motion, preview: p, drop }, theme, t) => {
    const invalid = p ? p.invalid : drop ? !drop.ok : false;
    if (invalid && !wasInvalid) shakeFrom = t;
    wasInvalid = invalid;
    if (!p && !drop) return;
    const zoom = camera.zoom;
    const since = t - shakeFrom;
    if (motion === 'full' && since < FX_S.shake)
      ctx.translate(
        ((SHAKE_PX / zoom) * Math.sin(since * SHAKE_HZ * 2 * Math.PI) * (FX_S.shake - since)) / FX_S.shake,
        0,
      );
    const danger = css(theme.danger);
    const halo = (x: number, y: number) => {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = invalid ? danger : css(theme.accent);
      ctx.lineWidth = HALO_PX / zoom;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(STATION_SIZE, STATION_MIN_PX / zoom) * HALO_R, 0, 2 * Math.PI);
      ctx.stroke();
    };
    if (drop) halo(drop.at.x, drop.at.y);
    if (!p) return;
    ctx.strokeStyle = p.invalid ? danger : css(theme.lines[p.slot]!);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.globalAlpha = ALPHA;
    ctx.lineWidth = theme.lineWidth;
    ctx.beginPath();
    p.path.forEach((v, i) => (i ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y)));
    ctx.stroke();
    dash[0] = BAND_DASH[0]! / zoom;
    dash[1] = BAND_DASH[1]! / zoom;
    ctx.setLineDash(dash);
    ctx.lineWidth = theme.lineWidth / 2;
    ctx.beginPath();
    p.band.forEach((v, i) => (i ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y)));
    ctx.stroke();
    ctx.setLineDash([]);
    const target = p.target === null ? null : world.stations.find((s) => s.id === p.target);
    if (target) halo(target.pos.x, target.pos.y);
  };
};
