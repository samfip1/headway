import { beforeAll, describe, expect, test } from 'vitest';
import { makeWorld } from '@/sim/testing';
import type { World } from '@/sim/types';
import { Camera } from '../camera';
import type { View } from '../renderer';
import type { CanvasTheme } from '../theme';
import { edgeIndicators, edgePoint, PLATE_MAX, PLATE_MIN } from './edge-indicators';

beforeAll(() => {
  globalThis.Path2D ??= class {} as typeof Path2D;
});

const c = { r: 255, g: 255, b: 255, a: 1 };
const theme = new Proxy({}, { get: (_, k) => (k === 'lineGlow' ? 0.14 : c) }) as CanvasTheme;
const noop = () => {};
const ctx = Object.fromEntries(
  [
    'arc',
    'beginPath',
    'closePath',
    'fill',
    'moveTo',
    'restore',
    'save',
    'scale',
    'stroke',
    'transform',
    'translate',
  ].map((k) => [k, noop]),
) as unknown as CanvasRenderingContext2D;

/** A 600 × 400 view on the middle of a 1800 × 1200 city, zoom 1, with `crowd` at each station. */
function frame(stations: [number, number, number][], insets = { top: 0, right: 0, bottom: 0, left: 0 }) {
  const w: World = makeWorld({
    city: { ...makeWorld().city, water: [], bounds: { w: 1800, h: 1200 } },
    stations: stations.map(([x, y]) => ['res', x, y] as const),
  });
  w.stations.forEach((s, i) => (s.crowd = stations[i]![2]));
  const camera = new Camera(w.city.bounds);
  camera.resize(600, 400);
  const view = { camera, motion: 'full', insets, chevrons: [] } as unknown as View;
  edgeIndicators()(ctx, w, view, theme, 0);
  return { w, view };
}

describe('edgePoint', () => {
  const box = { x0: 20, y0: 50, x1: 580, y1: 380 };
  const out = { x: 0, y: 0 };
  test('projects from the centre onto the edge, then clamps into the box', () => {
    expect(edgePoint(1000, 200, 600, 400, box, out)).toEqual({ x: 580, y: 200 }); // straight right
    expect(edgePoint(300, -500, 600, 400, box, out)).toEqual({ x: 300, y: 50 }); // straight up, under the top inset
    expect(edgePoint(900, 800, 600, 400, box, out)).toEqual({ x: 500, y: 380 }); // down-right: bottom edge first
    // Along the vector: (-600, -100) from the centre reaches the left edge halfway, 50 px above the centre.
    expect(edgePoint(-300, 100, 600, 400, box, out)).toEqual({ x: 20, y: 150 });
  });
});

describe('edge indicators', () => {
  test('one per crowding station out of view, none for those in view or not crowding', () => {
    const { w, view } = frame([
      [900, 600, 0.9], // in view
      [1700, 600, 0.5], // right
      [100, 100, 0.2], // up-left
      [900, 1150, 1], // below
      [100, 1100, 0], // not crowding
    ]);
    const ids = w.stations.map((s) => s.id);
    // Least urgent first, so the most urgent is drawn on top.
    expect(view.chevrons.map((c) => c.station)).toEqual([ids[2], ids[1], ids[3]]);
    const [upLeft, right, below] = view.chevrons;
    expect(right!.x).toBeGreaterThan(500);
    expect(right!.y).toBeCloseTo(200, 6);
    expect(below!.x).toBeCloseTo(300, 6);
    expect(below!.y).toBeGreaterThan(300);
    expect(upLeft!.x).toBeLessThan(100);
    expect(upLeft!.y).toBeLessThan(100);
    expect(upLeft!.r).toBeCloseTo(PLATE_MIN + (PLATE_MAX - PLATE_MIN) * 0.2, 6);
    expect(below!.r).toBe(PLATE_MAX);
  });

  test('stations behind the same corner get indicators side by side, not stacked', () => {
    const { view } = frame([
      [1750, 1150, 0.9],
      [1700, 1180, 0.4],
      [1780, 1100, 0.6],
    ]);
    expect(view.chevrons).toHaveLength(3);
    for (const a of view.chevrons)
      for (const b of view.chevrons)
        if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(a.r + b.r);
    // The most urgent keeps the corner.
    const top = view.chevrons.at(-1)!;
    const m = top.r * 1.6 + 6;
    expect(top).toMatchObject({ x: 600 - m, y: 400 - m });
  });

  test('stay clear of the HUD insets, and count a station under them as out of view', () => {
    const insets = { top: 60, right: 10, bottom: 80, left: 10 };
    const { view } = frame(
      [
        [900, 1150, 1],
        [900, -500, 0.5],
        [900, 410, 0.5], // in the view, but under the top bar
      ],
      insets,
    );
    expect(view.chevrons).toHaveLength(3);
    for (const c of view.chevrons) {
      const m = c.r * 1.6; // the tip
      expect(c.y - m).toBeGreaterThanOrEqual(insets.top);
      expect(c.y + m).toBeLessThanOrEqual(400 - insets.bottom);
    }
  });
});
