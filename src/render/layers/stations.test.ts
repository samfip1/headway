import { beforeAll, describe, expect, test } from 'vitest';
import { makeWorld } from '@/sim/testing';
import type { World } from '@/sim/types';
import { Camera } from '../camera';
import type { Motion, View } from '../renderer';
import type { CanvasTheme } from '../theme';
import { STATION_MIN_PX, STATION_SIZE, stationReach, stations } from './stations';
import { PulseSampler } from '@/features/pulse/sampler';

beforeAll(() => {
  globalThis.Path2D ??= class {} as typeof Path2D; // symbols.ts builds Path2Ds; nothing here draws them
});

const ink = { r: 255, g: 255, b: 255, a: 1 };
const theme = { land: ink, 'text-1': ink, accent: ink, stationStroke: 3 } as unknown as CanvasTheme;

/** Draws frames and records, per frame, the symbol sizes drawn (from drawSymbol's scale) and the arcs' radii. */
function harness(world: World, zoom = 1, motion: Motion = 'full') {
  const camera = new Camera({ w: 1000, h: 1000 });
  camera.resize(1000 * zoom, 1000 * zoom); // the whole city in view
  camera.zoom = zoom;
  const view: View = {
    camera,
    scale: 1,
    alpha: 0,
    dt: 1 / 60,
    motion,
    hover: null,
    selected: null,
    line: null,
    patterns: false,
    numerals: false,
    preview: null,
    events: [],
    insets: { top: 0, right: 0, bottom: 0, left: 0 },
    chevrons: [],
    pulse: { sampler: new PulseSampler(), on: false, heat: null, load: true, flows: true },
  };
  let sizes: number[] = [];
  let arcs: number[] = [];
  let ticks: number[][] = [];
  let from = [0, 0];
  const ctx = {
    globalAlpha: 1,
    lineWidth: 1,
    save() {},
    restore() {},
    translate() {},
    // drawSymbol scales its 24-unit box by k; the symbol (the circle) is 20 of those units
    scale: (k: number) => k !== 1 && sizes.push(Math.round(k * 20 * 1e6) / 1e6),
    beginPath() {},
    arc: (_x: number, _y: number, r: number) => arcs.push(r),
    moveTo: (x: number, y: number) => (from = [x, y]),
    lineTo: (x: number, y: number) => ticks.push([...from, x, y].map((v) => Math.round(v * 1e6) / 1e6)),
    fill() {},
    stroke() {},
  } as unknown as CanvasRenderingContext2D;
  const draw = stations();
  return {
    view,
    frame() {
      sizes = [];
      arcs = [];
      ticks = [];
      draw(ctx, world, view, theme, 0);
      return { sizes, arcs, ticks };
    },
  };
}

const one = (symbol: 'res' | 'air' = 'res') => makeWorld({ stations: [[symbol, 100, 100]] });

describe('stations layer', () => {
  test('pops in past full size and settles back, at k 14', () => {
    const h = harness(one());
    const seen = Array.from({ length: 90 }, () => h.frame().sizes[0]!);
    expect(seen[0]).toBeLessThan(STATION_SIZE / 2); // starts small
    expect(Math.max(...seen)).toBeGreaterThan(STATION_SIZE * 1.1); // overshoots
    expect(seen.at(-1)).toBeCloseTo(STATION_SIZE, 1); // and settles within 1.5 s
  });

  test('under reduced motion it is full size from the first frame, with no overshoot', () => {
    const h = harness(one(), 1, 'reduced');
    expect(h.frame().sizes).toEqual([STATION_SIZE]);
    expect(h.frame().sizes).toEqual([STATION_SIZE]);
  });

  test('never smaller than 12 CSS px on screen', () => {
    const h = harness(one(), 0.35, 'reduced');
    expect(h.frame().sizes[0]! * 0.35).toBeCloseTo(STATION_MIN_PX);
    expect(harness(one(), 3, 'reduced').frame().sizes[0]).toBe(STATION_SIZE);
  });

  test('landmarks get a second, larger outline', () => {
    const [outer, inner] = harness(one('air'), 1, 'reduced').frame().sizes;
    expect(outer).toBeCloseTo(STATION_SIZE * 1.4);
    expect(inner).toBe(STATION_SIZE);
  });

  test('hover glows and selection haloes only the station named in the view', () => {
    const w = makeWorld({
      stations: [
        ['res', 100, 100],
        ['off', 300, 100],
      ],
    });
    const h = harness(w, 1, 'reduced');
    expect(h.frame().arcs).toEqual([]);
    h.view.hover = w.stations[1]!.id;
    expect(h.frame().arcs).toEqual([STATION_SIZE * 0.85]);
    h.view.selected = w.stations[0]!.id;
    expect(h.frame().arcs).toEqual([STATION_SIZE * 0.8, STATION_SIZE * 0.85]);
    h.view.hover = h.view.selected = null;
    expect(h.frame().arcs).toEqual([]);
  });

  test('the glow fades rather than blinking, under full motion', () => {
    const w = one();
    const h = harness(w);
    for (let i = 0; i < 60; i++) h.frame();
    h.view.hover = w.stations[0]!.id;
    expect(h.frame().arcs.length).toBe(1);
    h.view.hover = null;
    expect(h.frame().arcs.length).toBe(1); // still fading out
    for (let i = 0; i < 30; i++) h.frame();
    expect(h.frame().arcs).toEqual([]);
  });

  test('stations off screen are not drawn, but keep their pop-in state', () => {
    const w = makeWorld({
      stations: [
        ['res', 500, 500],
        ['off', 5000, 500],
      ],
    });
    const h = harness(w);
    expect(h.frame().sizes.length).toBe(1);
    for (let i = 0; i < 90; i++) h.frame();
    w.stations[1]!.pos.x = 520; // now on screen: already full size, no second pop
    expect(h.frame().sizes[1]).toBeCloseTo(STATION_SIZE, 1);
  });

  test("interchanges get a ring 6 units out, with three 2-unit capacity ticks inside it, none at 12 o'clock", () => {
    const w = one(); // at 100, 100
    expect(harness(w, 1, 'reduced').frame().ticks).toEqual([]);
    w.stations[0]!.interchange = true;
    const { arcs, ticks } = harness(w, 1, 'reduced').frame();
    const r = STATION_SIZE / 2 + 6;
    expect(arcs).toEqual([r]);
    expect(ticks.length).toBe(3);
    expect(ticks[0]).toEqual([100, 100 + r, 100, 100 + r - 2]); // 6 o'clock, pointing in
    for (const [x0, y0, x1, y1] of ticks) {
      expect(Math.hypot(x0! - 100, y0! - 100)).toBeCloseTo(r, 6);
      expect(Math.hypot(x1! - x0!, y1! - y0!)).toBeCloseTo(2, 6);
      expect(y0!).toBeGreaterThan(100 - r); // not the top of the ring
    }
  });

  test("a landmark's ring is 6 units out from its outer outline, and the queue starts past it", () => {
    const w = one('air');
    const s = w.stations[0]!;
    const outline = (STATION_SIZE / 2) * 1.4;
    expect(stationReach(s, STATION_SIZE)).toBeCloseTo(outline, 6);
    s.interchange = true;
    expect(stationReach(s, STATION_SIZE)).toBeCloseTo(outline + 6, 6);
    expect(harness(w, 1, 'reduced').frame().arcs).toEqual([stationReach(s, STATION_SIZE)]);
  });
});
