// Game over (UI-015, design spec §9F): over FX_S.grey the map loses its colour, and the station that couldn't cope is
// ringed in --danger, drawn after the grey so it keeps its colour. The ring closes in from wider as it fades in.
// Under reduced motion both are there from the first frame. A screen layer, so the grey covers the whole view.
import { FX_S } from '@/content/balance';
import type { Vec } from '@/sim/types';
import type { LayerFactory } from '../renderer';
import { css } from '../theme';
import { crowdReach } from './crowding';
import { STATION_MIN_PX, STATION_SIZE } from './stations';

/** How much colour goes: not all, so the lines can still be told apart under the panel. */
const GREY = 0.85;
/** The ring: its gap past the crowding arc and its width, CSS px, and how much wider it starts. */
const RING_GAP = 5;
const RING_WIDTH = 3;
const RING_FROM = 1.8;

export const gameOver: LayerFactory = () => {
  let since = 0;
  const at: Vec = { x: 0, y: 0 };
  return (ctx, world, { camera, dt, motion }, theme) => {
    if (world.status !== 'over') return void (since = 0);
    since += dt;
    const a = motion === 'reduced' ? 1 : Math.min(1, since / FX_S.grey);
    // The 'saturation' blend keeps each pixel's hue and lightness and takes the fill's saturation: any grey does.
    ctx.globalCompositeOperation = 'saturation';
    ctx.globalAlpha = a * GREY;
    ctx.fillStyle = 'black';
    ctx.fillRect(0, 0, camera.w, camera.h);

    const s = world.stations.find((x) => x.id === world.over?.cause);
    if (!s) return;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = a;
    const size = Math.max(STATION_SIZE, STATION_MIN_PX / camera.zoom);
    const ease = 1 - (1 - a) ** 3;
    const r = (crowdReach(s, size) * camera.zoom + RING_GAP) * (RING_FROM + (1 - RING_FROM) * ease);
    camera.worldToScreen(s.pos, at);
    ctx.strokeStyle = css(theme.danger);
    ctx.lineWidth = RING_WIDTH;
    ctx.beginPath();
    ctx.arc(at.x, at.y, r, 0, 2 * Math.PI);
    ctx.stroke();
  };
};
