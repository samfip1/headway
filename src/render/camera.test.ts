import { describe, expect, test } from 'vitest';
import { float, seedStreams } from '@/sim/rng';
import type { Vec } from '@/sim/types';
import { AUTO_FIT_DELAY, bboxOf, type Box, Camera, inset, MARGIN, MAX_ZOOM, MIN_ZOOM } from './camera';

const CITY = { w: 1600, h: 1000 };
const rng = seedStreams(42).map;
const between = (lo: number, hi: number) => lo + (hi - lo) * float(rng);
const v = (): Vec => ({ x: 0, y: 0 });

/** A camera on the test city at a random size, position and zoom (already clamped). */
function randomCamera(): Camera {
  const c = new Camera(CITY);
  c.resize(between(320, 2560), between(320, 1440));
  c.zoom = between(MIN_ZOOM, MAX_ZOOM);
  c.x = between(-500, 2100);
  c.y = between(-500, 1500);
  c.clamp();
  return c;
}

/** Steps the camera through `secs` of 60 fps frames. */
function run(c: Camera, secs: number, box: Box | null) {
  for (let i = 0; i < Math.round(secs * 60); i++) c.update(1 / 60, box);
}

const view = (c: Camera) => ({ x: c.x, y: c.y, zoom: c.zoom });

describe('transforms', () => {
  test('screenToWorld undoes worldToScreen', () => {
    for (let i = 0; i < 500; i++) {
      const c = randomCamera();
      const p = { x: between(-1000, 3000), y: between(-1000, 3000) };
      const back = c.screenToWorld(c.worldToScreen(p, v()), v());
      expect(back.x).toBeCloseTo(p.x, 9);
      expect(back.y).toBeCloseTo(p.y, 9);
    }
  });

  test('applyTo sets the same mapping, times the backing scale', () => {
    const c = randomCamera();
    let m: number[] = [];
    const ctx = { setTransform: (...a: number[]) => (m = a) } as unknown as CanvasRenderingContext2D;
    c.applyTo(ctx, 2);
    const p = { x: 123, y: 456 };
    const s = c.worldToScreen(p, v());
    expect(m[0]! * p.x + m[2]! * p.y + m[4]!).toBeCloseTo(2 * s.x, 9);
    expect(m[1]! * p.x + m[3]! * p.y + m[5]!).toBeCloseTo(2 * s.y, 9);
  });
});

describe('zoomAt', () => {
  test('keeps the world point under the cursor fixed (within 1e-6)', () => {
    for (let i = 0; i < 500; i++) {
      // Far enough inside the city that the clamp never has to step in.
      const c = new Camera(CITY);
      c.resize(800, 500);
      c.zoom = between(1, 3);
      c.x = between(600, 1000);
      c.y = between(400, 600);
      const cursor = { x: between(0, 800), y: between(0, 500) };
      const before = c.screenToWorld(cursor, v());
      c.zoomAt(cursor.x, cursor.y, between(1, 3) / c.zoom);
      const after = c.screenToWorld(cursor, v());
      expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(1e-6);
    }
  });

  test(`stops at ${MIN_ZOOM} and ${MAX_ZOOM}, still about the cursor`, () => {
    const c = new Camera(CITY);
    c.resize(800, 500);
    const before = c.screenToWorld({ x: 500, y: 300 }, v());
    c.zoomAt(500, 300, 100);
    expect(c.zoom).toBe(MAX_ZOOM);
    const after = c.screenToWorld({ x: 500, y: 300 }, v());
    expect(after.x).toBeCloseTo(before.x, 6);
    c.zoomAt(500, 300, 0.001);
    expect(c.zoom).toBe(MIN_ZOOM);
  });
});

describe('clamp', () => {
  test('after any pan or zoom the view stays inside the city plus the margin, or is centred', () => {
    for (let i = 0; i < 300; i++) {
      const c = randomCamera();
      for (let j = 0; j < 10; j++) {
        if (float(rng) < 0.5) c.panBy(between(-3000, 3000), between(-3000, 3000));
        else c.zoomAt(between(0, c.w), between(0, c.h), between(0.2, 5));
        expect(c.zoom).toBeGreaterThanOrEqual(c.minZoom);
        expect(c.zoom).toBeLessThanOrEqual(MAX_ZOOM);
        for (const [centre, half, size] of [
          [c.x, c.w / 2 / c.zoom, CITY.w],
          [c.y, c.h / 2 / c.zoom, CITY.h],
        ] as const) {
          if (2 * half > size * (1 + 2 * MARGIN)) expect(centre).toBe(size / 2);
          else {
            expect(centre - half).toBeGreaterThanOrEqual(-MARGIN * size - 1e-9);
            expect(centre + half).toBeLessThanOrEqual(size * (1 + MARGIN) + 1e-9);
          }
        }
      }
    }
  });
});

test('a pan can reach the margin, and no further', () => {
  const c = new Camera(CITY);
  c.resize(800, 500);
  c.panBy(1e6, 1e6);
  const tl = c.screenToWorld({ x: 0, y: 0 }, v());
  expect(tl.x).toBeCloseTo(-MARGIN * CITY.w, 9);
  expect(tl.y).toBeCloseTo(-MARGIN * CITY.h, 9);
  c.panBy(-1e6, -1e6);
  const br = c.screenToWorld({ x: 800, y: 500 }, v());
  expect(br.x).toBeCloseTo((1 + MARGIN) * CITY.w, 9);
  expect(br.y).toBeCloseTo((1 + MARGIN) * CITY.h, 9);
});

describe('fit', () => {
  test('frames the box with the padding, tight on one axis', () => {
    const c = new Camera(CITY);
    c.resize(900, 560);
    const box = { x0: 400, y0: 300, x1: 1200, y1: 700 };
    c.pad = inset(40);
    c.fit(box);
    const a = c.worldToScreen({ x: box.x0, y: box.y0 }, v());
    const b = c.worldToScreen({ x: box.x1, y: box.y1 }, v());
    expect(Math.min(a.x, a.y, c.w - b.x, c.h - b.y)).toBeCloseTo(40, 9);
    expect(a.x).toBeGreaterThanOrEqual(40 - 1e-9);
    expect(a.y).toBeGreaterThanOrEqual(40 - 1e-9);
  });

  test('bboxOf: the box around every position, or null for none', () => {
    const box = { x0: 0, y0: 0, x1: 0, y1: 0 };
    expect(bboxOf([], box)).toBeNull();
    const pts = [
      { x: 5, y: 9 },
      { x: -2, y: 4 },
      { x: 7, y: 1 },
    ].map((pos) => ({ pos }));
    expect(bboxOf(pts, box)).toEqual({ x0: -2, y0: 1, x1: 7, y1: 9 });
  });
});

describe('auto-fit', () => {
  const stations = { x0: 300, y0: 200, x1: 1300, y1: 800 };
  /** Zoomed in on the middle, with most stations out of view. */
  function zoomedIn() {
    const c = new Camera(CITY);
    c.resize(900, 560);
    c.zoom = 2;
    c.pad = inset(40);
    return c;
  }
  const inView = (c: Camera, pad: number) => {
    const a = c.worldToScreen({ x: stations.x0, y: stations.y0 }, v());
    const b = c.worldToScreen({ x: stations.x1, y: stations.y1 }, v());
    return a.x >= pad && a.y >= pad && b.x <= c.w - pad && b.y <= c.h - pad;
  };

  test('eases out until every station is in view, then settles', () => {
    const c = zoomedIn();
    c.update(1 / 60, stations);
    expect(c.zoom).toBeLessThan(2); // starts at once: nobody has touched the camera
    expect(c.zoom).toBeGreaterThan(1.8); // and eases rather than jumps
    run(c, 3, stations);
    expect(inView(c, 39)).toBe(true);
    const settled = view(c);
    run(c, 2, stations);
    expect(view(c)).toEqual(settled);
  });

  test('never zooms in by itself: a small group off-screen is panned to, not zoomed into', () => {
    const c = zoomedIn();
    c.zoom = 1;
    c.x = 450;
    c.clamp();
    const far = { x0: 1400, y0: 480, x1: 1420, y1: 520 };
    run(c, 5, far);
    expect(c.zoom).toBe(1);
    expect(c.x).toBeGreaterThan(1000);
  });

  test.each([
    ['pans', (c: Camera) => c.panBy(10, 0)],
    ['zooms', (c: Camera) => c.zoomAt(450, 280, 1.01)],
  ])(`waits ${AUTO_FIT_DELAY} s after the player %s`, (_, act) => {
    const c = zoomedIn();
    act(c);
    const before = view(c);
    run(c, AUTO_FIT_DELAY - 0.1, stations);
    expect(view(c)).toEqual(before);
    run(c, 0.2, stations);
    expect(c.zoom).toBeLessThan(before.zoom);
  });

  test('never moves while the player is dragging, or when switched off', () => {
    const c = zoomedIn();
    c.held = true;
    run(c, 10, stations);
    expect(c.zoom).toBe(2);
    c.held = false;
    c.autoFit = false;
    run(c, 10, stations);
    expect(c.zoom).toBe(2);
  });

  test('with reduced motion it jumps in one frame', () => {
    const c = zoomedIn();
    c.snap = true;
    c.update(1 / 60, stations);
    expect(inView(c, 40 - 1e-9)).toBe(true);
  });
});

describe('crowding nudge (CANVAS-009)', () => {
  /** Zoomed in on the middle, hands-off from the start, with a station about to overcrowd far to the right. */
  const urgent = { x: 1450, y: 500 };
  const pad = 40;
  function setUp() {
    const c = new Camera(CITY);
    c.resize(900, 560);
    c.zoom = 2;
    c.pad = inset(pad);
    c.clamp();
    return c;
  }
  const nudge = (c: Camera, secs: number, p: Vec | null = urgent) => {
    for (let i = 0; i < Math.round(secs * 60); i++) c.update(1 / 60, null, p);
  };
  const shown = (c: Camera, p: Vec) => {
    const s = c.worldToScreen(p, v());
    return s.x >= pad - 1 && s.x <= c.w - pad + 1 && s.y >= pad - 1 && s.y <= c.h - pad + 1;
  };

  test('pans, at the same zoom, until the station is just in view, then stops', () => {
    const c = setUp();
    expect(shown(c, urgent)).toBe(false);
    c.update(1 / 60, null, urgent);
    expect(c.x).toBeGreaterThan(800); // eases rather than jumps
    expect(shown(c, urgent)).toBe(false);
    nudge(c, 3);
    expect(shown(c, urgent)).toBe(true);
    expect(c.zoom).toBe(2);
    expect(c.worldToScreen(urgent, v()).x).toBeGreaterThan(c.w - pad - 2); // the least pan: at the edge, not centred
    const settled = view(c);
    nudge(c, 2);
    expect(view(c)).toEqual(settled);
  });

  test(`waits ${AUTO_FIT_DELAY} s after the player moves the camera, never moves while held, and can be off`, () => {
    const c = setUp();
    c.panBy(1, 0);
    const before = view(c);
    nudge(c, AUTO_FIT_DELAY - 0.1);
    expect(view(c)).toEqual(before);
    nudge(c, 0.2);
    expect(c.x).toBeGreaterThan(before.x);

    const held = setUp();
    held.held = true;
    nudge(held, 10);
    expect(shown(held, urgent)).toBe(false);

    const off = setUp();
    off.nudge = false;
    nudge(off, 10);
    expect(view(off)).toEqual(view(setUp()));
  });

  test('takes over from auto-fit while a station is urgent', () => {
    const c = setUp();
    const all = { x0: 100, y0: 100, x1: 1500, y1: 900 };
    for (let i = 0; i < 300; i++) c.update(1 / 60, all, urgent);
    expect(c.zoom).toBe(2); // auto-fit would have zoomed out
    expect(shown(c, urgent)).toBe(true);
    for (let i = 0; i < 300; i++) c.update(1 / 60, all, null);
    expect(c.zoom).toBeLessThan(2);
  });

  test('with reduced motion it jumps in one frame', () => {
    const c = setUp();
    c.snap = true;
    c.update(1 / 60, null, urgent);
    expect(shown(c, urgent)).toBe(true);
  });
});

describe('HUD insets (UI-019)', () => {
  // A phone on its side and one upright, with what their HUD covers and a hit radius on top
  test.each([
    [844, 390, inset(28, { top: 66, right: 8, bottom: 72, left: 8 })],
    [390, 844, inset(28, { top: 60, right: 8, bottom: 124, left: 8 })],
    [320, 568, inset(28, { top: 112, right: 8, bottom: 124, left: 8 })],
  ])('a %i × %i view shows the whole city clear of them, and then stays put', (w, h, pad) => {
    const c = new Camera(CITY);
    c.pad = pad;
    c.resize(w, h);
    c.snap = true;
    const city = { x0: 0, y0: 0, x1: CITY.w, y1: CITY.h };
    c.update(1 / 60, city);
    const a = c.worldToScreen({ x: 0, y: 0 }, v());
    const b = c.worldToScreen({ x: CITY.w, y: CITY.h }, v());
    expect(a.x).toBeGreaterThanOrEqual(pad.left - 1);
    expect(a.y).toBeGreaterThanOrEqual(pad.top - 1);
    expect(b.x).toBeLessThanOrEqual(w - pad.right + 1);
    expect(b.y).toBeLessThanOrEqual(h - pad.bottom + 1);
    const settled = view(c);
    run(c, 1, city);
    expect(view(c)).toEqual(settled);
  });

  test('a large view keeps the usual zoom limit', () => {
    const c = new Camera(CITY);
    c.pad = inset(60);
    c.resize(1440, 900);
    c.zoomAt(720, 450, 0.01);
    expect(c.zoom).toBe(MIN_ZOOM);
  });

  test('a station at the edge of the city can be panned out from under them', () => {
    const c = new Camera(CITY);
    c.pad = inset(0, { top: 0, right: 0, bottom: 200, left: 0 });
    c.resize(390, 600);
    c.panBy(0, -1e6);
    expect(c.worldToScreen({ x: 800, y: CITY.h }, v()).y).toBeLessThan(600 - 200);
  });

  test('the nudge brings a station in clear of them', () => {
    const c = new Camera(CITY);
    c.pad = inset(0, { top: 0, right: 0, bottom: 200, left: 0 });
    c.resize(390, 600);
    c.snap = true;
    const urgent = { x: 800, y: 780 };
    c.update(1 / 60, null, urgent);
    expect(c.worldToScreen(urgent, v()).y).toBeCloseTo(400, 6);
  });

  test('turning the phone and back keeps the centre', () => {
    const c = new Camera(CITY);
    c.resize(390, 844);
    c.zoom = 1.5;
    c.x = 700;
    c.y = 520;
    c.clamp();
    const before = view(c);
    c.resize(844, 390);
    expect(view(c)).toEqual(before);
    c.resize(390, 844);
    expect(view(c)).toEqual(before);
  });
});

describe('glide (UI-015)', () => {
  const box = { x0: 200, y0: 150, x1: 1400, y1: 850 };

  test('pulls out to frame the box over its time, then resolves', async () => {
    const c = new Camera(CITY);
    c.resize(900, 560);
    c.zoom = 2;
    c.centreOn({ x: 300, y: 300 });
    c.pad = inset(24, { top: 0, right: 0, bottom: 200, left: 0 });
    let landed = false;
    const done = c.glide(box, 0.7).then(() => (landed = true));
    run(c, 0.35, box);
    await Promise.resolve();
    expect(landed).toBe(false);
    expect(c.zoom).toBeLessThan(2);
    run(c, 0.4, box);
    await done;
    const a = c.worldToScreen({ x: box.x0, y: box.y0 }, v());
    const b = c.worldToScreen({ x: box.x1, y: box.y1 }, v());
    expect(a.x).toBeGreaterThanOrEqual(24 - 1e-6);
    expect(a.y).toBeGreaterThanOrEqual(24 - 1e-6);
    expect(b.y).toBeLessThanOrEqual(560 - 224 + 1e-6); // clear of the panel along the bottom
  });

  test('never zooms in, and lands at once under reduced motion', async () => {
    const c = new Camera(CITY);
    c.resize(900, 560);
    c.zoom = c.minZoom;
    c.snap = true;
    const done = c.glide({ x0: 790, y0: 490, x1: 810, y1: 510 }, 0.7);
    c.update(1 / 60, null);
    await done;
    expect(c.zoom).toBe(c.minZoom);
  });
});
