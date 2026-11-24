import { expect, test } from 'vitest';
import { NSYM, PulseSampler } from '@/features/pulse/sampler';
import { SYMBOLS } from '@/sim/city';
import { stationName } from '@/sim/names';
import { makeWorld } from '@/sim/testing';
import type { Symbol } from '@/sim/types';
import { Camera } from '../camera';
import type { View } from '../renderer';
import type { CanvasTheme } from '../theme';
import { pulseFlows } from './pulse-flows';

const theme = {
  'text-1': { r: 255, g: 255, b: 255, a: 1 },
  land: { r: 0, g: 0, b: 0, a: 1 },
  fade: 0,
} as unknown as CanvasTheme;

// res 1 ─ off 2 ─ ret 3 on one line; hos 4 on none
function setup(motion: 'full' | 'reduced') {
  const w = makeWorld({
    stations: [
      ['res', 100, 300],
      ['off', 400, 300],
      ['ret', 700, 300],
      ['hos', 100, 500],
    ],
    lines: [[0, 1, 2]],
  });
  const sampler = new PulseSampler();
  const key = (i: number, s: Symbol) => w.stations[i]!.id * NSYM + SYMBOLS.indexOf(s);
  // the busiest has no route (the sampler never ranks one, but the layer mustn't trip on it)
  sampler.flows.set([key(0, 'hos'), key(0, 'off'), key(2, 'res'), key(1, 'ret'), key(0, 'ret')]);
  sampler.flowRate.set([20, 12, 6, 3, 1.25]);
  const camera = new Camera(w.city.bounds);
  camera.resize(w.city.bounds.w, w.city.bounds.h);
  camera.zoom = 1;
  const view = {
    camera,
    dt: 0.016,
    motion,
    pointer: null,
    pulse: { sampler, on: true, heat: null, load: true, flows: true },
  } as unknown as View;
  let strokes = 0;
  let fills = 0;
  const ctx = {
    setLineDash() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    stroke: () => strokes++,
    fill: () => fills++,
  };
  const draw = pulseFlows();
  return {
    w,
    view,
    frame() {
      strokes = fills = 0;
      draw(ctx as unknown as CanvasRenderingContext2D, w, view, theme, 1);
      return { strokes, fills };
    },
  };
}

test('one ribbon per flow with a route; arrowheads only under reduced motion', () => {
  expect(setup('full').frame()).toEqual({ strokes: 8, fills: 0 }); // each cased, then inked
  const still = setup('reduced').frame();
  expect(still.fills).toBe(4); // each ribbon's arrowheads, as one path
  expect(still.strokes).toBe(12); // and their casing
});

test('the pointer on a ribbon names it', () => {
  const h = setup('full');
  h.frame();
  expect(h.view.pulse.label).toBeNull();
  h.view.pointer = { x: 250, y: 302 }; // between res 1 and off 2: res 1 → Office, and res 1 → Retail beyond it
  h.frame();
  const from = stationName(h.w.seed, h.w.stations[0]!);
  expect(h.view.pulse.label?.text).toBe(`${from} → Office · 12/min`); // the busier of the two under it
  h.view.pointer = { x: 550, y: 300 };
  h.frame();
  expect(h.view.pulse.label?.text).toMatch(/→ (Residential · 6\.0|Retail · 3\.0)\/min$/);
  h.view.pointer = { x: 100, y: 100 };
  h.frame();
  expect(h.view.pulse.label).toBeNull();
});
