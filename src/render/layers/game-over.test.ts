import { expect, test } from 'vitest';
import { FX_S } from '@/content/balance';
import { makeWorld } from '@/sim/testing';
import { Camera } from '../camera';
import type { Motion, View } from '../renderer';
import type { CanvasTheme } from '../theme';
import { gameOver } from './game-over';

const c = { r: 255, g: 0, b: 0, a: 1 };
const theme = new Proxy({}, { get: () => c }) as CanvasTheme;

/** Draws frames `dt` apart; returns, per frame, the grey fill's alpha and the ring (centre, radius, alpha). */
function frames(motion: Motion, dts: number[]) {
  const w = makeWorld({
    stations: [
      ['res', 300, 300],
      ['off', 600, 400],
    ],
  });
  const camera = new Camera(w.city.bounds);
  camera.resize(1000, 800);
  const layer = gameOver();
  const out: { grey?: number; ring?: { x: number; y: number; r: number; alpha: number } }[] = [];
  let f: (typeof out)[number] = {};
  let arc = { x: 0, y: 0, r: 0 };
  const ctx = {
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    fillRect: () => ctx.globalCompositeOperation === 'saturation' && (f.grey = ctx.globalAlpha),
    beginPath() {},
    arc: (x: number, y: number, r: number) => (arc = { x, y, r }),
    stroke: () => (f.ring = { ...arc, alpha: ctx.globalAlpha }),
  };
  const draw = (dt: number) => {
    f = {};
    layer(ctx as unknown as CanvasRenderingContext2D, w, { camera, motion, dt } as View, theme, 0);
    out.push(f);
  };
  draw(1 / 60); // still running: nothing
  w.status = 'over';
  w.over = { score: 0, ticks: 0, cause: w.stations[1]!.id, busiest: [], topLines: [], weekly: [] };
  for (const dt of dts) draw(dt);
  return { out, at: camera.worldToScreen(w.stations[1]!.pos, { x: 0, y: 0 }) };
}

test('nothing while the game runs, then the grey and the ring come in over FX_S.grey and stay', () => {
  const { out, at } = frames('full', [FX_S.grey / 2, FX_S.grey / 2, 1]);
  expect(out[0]).toEqual({});
  const [half, full, later] = out.slice(1);
  expect(half!.grey).toBeGreaterThan(0);
  expect(half!.grey).toBeLessThan(full!.grey!);
  expect(half!.ring!.r).toBeGreaterThan(full!.ring!.r); // closing in
  expect(full!.ring).toMatchObject({ x: at.x, y: at.y, alpha: 1 });
  expect(later).toEqual(full);
});

test('under reduced motion it is all there on the first frame', () => {
  const reduced = frames('reduced', [1 / 60]).out[1];
  const settled = frames('full', [1]).out[1];
  expect(reduced).toEqual(settled);
});
