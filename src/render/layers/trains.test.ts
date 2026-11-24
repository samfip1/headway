import { beforeAll, describe, expect, test } from 'vitest';
import { CORRIDOR_OFFSET, DT, TICK_HZ, TRAIN_CRUISE_SPEED } from '@/content/balance';
import { legsFor } from '@/sim/line-geometry';
import { fixtureCity, makeWorld, run } from '@/sim/testing';
import type { Command, Id, Symbol, Vec, World } from '@/sim/types';
import { Camera } from '../camera';
import type { Motion, View } from '../renderer';
import { type CanvasTheme, css } from '../theme';
import { CAR_LENGTH, CAR_PITCH, trains } from './trains';
import { PulseSampler } from '@/features/pulse/sampler';

beforeAll(() => {
  globalThis.Path2D ??= class {} as typeof Path2D; // glyph paths are built, never drawn
});

const rgba = (r: number) => ({ r, g: 0, b: 0, a: 1 });
const theme = {
  land: rgba(1),
  'text-1': rgba(2),
  lines: [10, 11, 12, 13, 14, 15, 16].map(rgba),
  lineGlow: 0.14,
} as unknown as CanvasTheme;
const LINE_0 = css(rgba(10));

type Rect = { x: number; y: number; ux: number; uy: number; a: number; style: unknown };
type Frame = { rects: Rect[]; fills: unknown[]; glyphs: (Vec & { style: unknown })[] };

/**
 * Runs the game loop as engine/loop.ts does (ticks by real time × speed, alpha the share of the next tick) and
 * draws the layer each frame into a fake context, recording each car (from the transform at its roundRect), each
 * plain fill's style, and each rider glyph's centre. The base transform is the identity: world units.
 */
function harness(w: World, { hz = 60, speed = 1, motion = 'full' as Motion } = {}) {
  let f: Frame = { rects: [], fills: [], glyphs: [] };
  let m = [1, 0, 0, 1, 0, 0];
  const ctx = {
    globalAlpha: 1,
    fillStyle: '' as unknown,
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    setTransform: (...a: number[]) => (m = a.length === 6 ? a : [1, 0, 0, 1, 0, 0]),
    createLinearGradient: () => ({ addColorStop() {} }),
    beginPath() {},
    moveTo() {},
    closePath() {},
    arc() {},
    roundRect() {
      f.rects.push({ x: m[4]!, y: m[5]!, ux: m[0]!, uy: m[1]!, a: this.globalAlpha, style: this.fillStyle });
    },
    fill(path?: unknown) {
      if (path) f.glyphs.push({ x: m[4]! + m[0]! * 12, y: m[5]! + m[3]! * 12, style: this.fillStyle });
      else f.fills.push(this.fillStyle);
    },
  };
  const view: View = {
    camera: new Camera({ w: 1000, h: 600 }),
    scale: 1,
    alpha: 0,
    dt: 1 / hz,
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
  const draw = trains();
  const tickMs = 1000 / TICK_HZ;
  let acc = 0;
  return {
    view,
    frame(cmds: Record<number, Command[]> = {}): Frame {
      acc += (1000 / hz) * speed;
      while (acc >= tickMs) {
        run(w, 1, cmds);
        acc -= tickMs;
      }
      view.alpha = acc / tickMs;
      f = { rects: [], fills: [], glyphs: [] };
      draw(ctx as unknown as CanvasRenderingContext2D, w, view, theme, 0);
      return f;
    },
  };
}

const world = (stations: [number, number][], lines: number[][], cars = 0) =>
  makeWorld({
    city: { ...fixtureCity(), start: { lines: 3, locos: 3, cars, crossings: 2, interchanges: 0 } },
    stations: stations.map(([x, y]): [Symbol, number, number] => ['res', x, y]),
    lines,
  });
const addCars = (w: World, n: number) => {
  for (let i = 0; i < n; i++) run(w, 1, { [w.tick]: [{ t: 'car.add', train: w.trains[0]!.id }] });
};
const gap = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);

/** Distance from p to a line's track, its end segments carried on straight (where a train overhangs a terminus). */
function offTrack(w: World, line: Id, p: Vec): number {
  const { pts } = legsFor(w, line)!;
  let best = Infinity;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const lo = i === 0 ? -Infinity : 0;
    const hi = i + 4 === pts.length ? Infinity : 1;
    const ax = pts[i]!;
    const ay = pts[i + 1]!;
    const dx = pts[i + 2]! - ax;
    const dy = pts[i + 3]! - ay;
    const t = Math.max(lo, Math.min(hi, ((p.x - ax) * dx + (p.y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(p.x - ax - t * dx, p.y - ay - t * dy));
  }
  return best;
}

describe('how a train is drawn', () => {
  test('a capsule per car in the line colour, laid out along the track, centred on the train', () => {
    const w = world(
      [
        [100, 100],
        [400, 100],
      ],
      [[0, 1]],
      2,
    );
    addCars(w, 2);
    const { rects } = harness(w).frame();
    // At its first stop, heading east: three cars, 29 units apart, the middle one on the station
    expect(rects.map(({ x, y }) => [Math.round(x), Math.round(y)])).toEqual([
      [100 + CAR_PITCH, 100],
      [100, 100],
      [100 - CAR_PITCH, 100],
    ]);
    for (const r of rects) expect([r.ux, r.uy, r.style]).toEqual([1, 0, LINE_0]);
  });

  test('cars hug bends: both ends of every car stay on the track all the way along (within a unit)', () => {
    const w = world(
      [
        [100, 100],
        [400, 250],
      ],
      [[0, 1]],
      2,
    );
    addCars(w, 2);
    const h = harness(w);
    let worst = 0;
    for (let i = 0; i < 400; i++)
      for (const r of h.frame().rects)
        for (const s of [-1, 1]) {
          const end = {
            x: r.x + (s * r.ux * (CAR_LENGTH - 2)) / 2,
            y: r.y + (s * r.uy * (CAR_LENGTH - 2)) / 2,
          };
          worst = Math.max(worst, offTrack(w, w.lines[0]!.id, end));
        }
    expect(worst).toBeLessThan(1); // a car's straight body cuts inside a bend a little
  });

  test('riders sit inside their car as destination glyphs in --land, 6 to a car', () => {
    const w = world(
      [
        [100, 100],
        [400, 100],
      ],
      [[0, 1]],
      1,
    );
    addCars(w, 1);
    const t = w.trains[0]!;
    for (let i = 0; i < 8; i++) t.riders.push({ id: 900 + i, dest: 'off', origin: 1, bornTick: 0 });
    const { rects, glyphs } = harness(w).frame();
    expect(glyphs).toHaveLength(8);
    const inCar = (car: Rect) => glyphs.filter((g) => gap(g, car) < CAR_LENGTH / 2);
    expect(inCar(rects[0]!)).toHaveLength(6);
    expect(inCar(rects[1]!)).toHaveLength(2);
    for (const g of glyphs) expect(g.style).toBe(css(rgba(1)));
  });

  test('the headlight: a cone while running, gone while standing; a static dot under reduced motion', () => {
    const w = world(
      [
        [100, 100],
        [400, 100],
      ],
      [[0, 1]],
    );
    const isCone = (s: unknown) => typeof s === 'object';
    const full = harness(w);
    expect(full.frame().fills.some(isCone)).toBe(false); // a new train waits before setting off
    let lit = false;
    for (let i = 0; i < 60 && !lit; i++) lit = full.frame().fills.some(isCone);
    expect(lit).toBe(true);
    const reduced = harness(w, { motion: 'reduced' }).frame();
    expect(reduced.fills).toEqual([css(rgba(2)), LINE_0]); // the dot in --text-1, then the car
  });

  test('picking another line in the strip dims this line’s trains', () => {
    const w = world(
      [
        [100, 100],
        [400, 100],
        [100, 400],
        [400, 400],
      ],
      [
        [0, 1],
        [2, 3],
      ],
    );
    const h = harness(w, { motion: 'reduced' });
    h.view.line = w.lines[1]!.id;
    expect(h.frame().rects.map((r) => r.a)).toEqual([0.4, 1]);
  });
});

describe('smooth at any frame rate and speed (no jitter)', () => {
  // Two legs, each with a 45° bend half-way: a train cruises through both bends
  const stations: [number, number][] = [
    [100, 100],
    [500, 300],
    [100, 500],
  ];
  for (const [hz, speed] of [
    [60, 1],
    [120, 1],
    [144, 1],
    [60, 4],
    [120, 4],
  ] as const)
    test(`${hz} Hz at ${speed}×: while cruising, it moves smoothly every frame`, () => {
      const w = world(stations, [[0, 1, 2]]);
      const h = harness(w, { hz, speed });
      const perFrame = (TRAIN_CRUISE_SPEED * speed) / hz;
      let last: Vec | null = null;
      let lastMove = NaN;
      let worst = 0;
      let cruising = 0;
      for (let i = 0; i < 12 * hz; i++) {
        const t = w.trains[0]!;
        const was = t.speed;
        const { rects } = h.frame();
        const now = rects[0]!;
        const move = last ? gap(now, last) : NaN;
        if (
          was === TRAIN_CRUISE_SPEED &&
          t.speed === TRAIN_CRUISE_SPEED &&
          move === move &&
          lastMove === lastMove
        ) {
          cruising++;
          worst = Math.max(worst, Math.abs(move - lastMove));
        }
        last = now;
        lastMove = was === TRAIN_CRUISE_SPEED ? move : NaN;
      }
      expect(cruising).toBeGreaterThan(hz); // a second or more of cruising, through the bends
      // Each frame moves as far as the one before. Drawn where the last tick left it instead, it would move 0 or a
      // whole tick (2.8 units) a frame at 1×. What change there is comes from a car cutting a bend's corner: its
      // middle runs at cos 22.5° (92 %) of the train's speed while it straddles the bend.
      expect(worst).toBeLessThan(0.08 * perFrame + 0.01);
    });

  test('a three-car train turning at both termini never jumps', () => {
    const w = world(
      [
        [100, 100],
        [300, 200],
        [500, 200],
      ],
      [[0, 1, 2]],
      2,
    );
    addCars(w, 2);
    const h = harness(w);
    let prev = h.frame().rects;
    let worst = 0;
    for (let i = 0; i < 60 * 30; i++) {
      const { rects } = h.frame();
      rects.forEach((r, k) => (worst = Math.max(worst, gap(r, prev[k]!))));
      prev = rects;
    }
    expect(worst).toBeLessThanOrEqual(TRAIN_CRUISE_SPEED * DT + 0.01); // a tick's travel at most
  });
});

describe('each car keeps its place in the train', () => {
  const S: [number, number][] = [
    [100, 100],
    [250, 100],
    [400, 100],
  ];
  const ofLine1 = (f: Frame) => f.rects.filter((r) => r.style === LINE_0);

  test('reversing the line’s stops (the track now runs the other way) leaves its train alone', () => {
    const w = world(S, [[0, 1, 2]], 2);
    addCars(w, 2);
    const h = harness(w);
    for (let i = 0; i < 90; i++) h.frame();
    const ids = w.stations.map((s) => s.id);
    const reverse: Command = {
      t: 'line.replaceStops',
      line: w.lines[0]!.id,
      stops: ids.reverse(),
      loop: false,
    };
    let prev = ofLine1(h.frame());
    let pending = true;
    for (let i = 0; i < 60 * 10; i++) {
      const tick = w.tick;
      const cars = ofLine1(h.frame(pending ? { [tick]: [reverse] } : {}));
      if (w.tick > tick) pending = false;
      expect(cars.map((c) => c.a > 0.99)).toEqual([true, true, true]); // no car fades out and back in
      cars.forEach((c, k) => expect(gap(c, prev[k]!)).toBeLessThanOrEqual(TRAIN_CRUISE_SPEED * DT + 0.01));
      prev = cars;
    }
    expect(pending).toBe(false);
    expect(w.lines[0]!.stops[0]).toBe(w.stations[2]!.id);
  });

  test('a carriage added fades in on its own; the others slide over to keep the train centred', () => {
    const w = world(S, [[0, 1, 2]], 1);
    const h = harness(w);
    for (let i = 0; i < 90; i++) h.frame();
    const add: Command = { t: 'car.add', train: w.trains[0]!.id };
    let prev = ofLine1(h.frame());
    let pending = true;
    const faded: number[] = [];
    for (let i = 0; i < 60; i++) {
      const tick = w.tick;
      const cars = ofLine1(h.frame(pending ? { [tick]: [add] } : {}));
      if (w.tick > tick) pending = false;
      expect(cars[0]!.a).toBeGreaterThan(0.99); // the locomotive never fades
      expect(gap(cars[0]!, prev[0]!)).toBeLessThan(TRAIN_CRUISE_SPEED * DT + 4); // a tick, plus a step of the slide
      if (cars.length === 2) faded.push(cars[1]!.a);
      prev = cars;
    }
    expect(faded[0]).toBeLessThan(0.25);
    expect(faded.at(-1)).toBeGreaterThan(0.99);
  });
});

describe('no visible teleport through line edits (TRAIN-004 cases)', () => {
  // Line 1 runs S0 → S3 along y 100; S4 is below S2, S5–S7 make a second line. All west of the river.
  const S: [number, number][] = [
    [100, 100],
    [220, 100],
    [340, 100],
    [460, 100],
    [340, 260],
    [100, 420],
    [460, 260],
    [300, 420],
  ];
  const FAINT = 0.25; // a fade's first frame at 60 Hz is 0.21
  const BOUND = TRAIN_CRUISE_SPEED * DT + CORRIDOR_OFFSET + 1;

  /**
   * Runs until the train on line 1 is between `from` and `to` (station indexes), applies `edit`, and runs on for
   * 20 s. Each frame, every car drawn at more than FAINT alpha must be within BOUND of some car drawn the frame
   * before (at any alpha): anything else would be a visible jump. Returns the world afterwards.
   */
  function check(from: number, to: number, edit: (w: World) => Command, cars = 1): World {
    const w = world(
      S,
      [
        [0, 1, 2, 3],
        [5, 7],
      ],
      cars,
    );
    addCars(w, cars);
    const h = harness(w);
    const between = () => {
      const x = w.trains[0]!.prev.x;
      return w.trains[0]!.dwell === 0 && x > S[from]![0] + 20 && x < S[to]![0] - 20;
    };
    let prev = h.frame().rects;
    let edited = -1;
    let pending: Command | null = null;
    let worst = 0;
    for (let i = 0; i < 60 * 40; i++) {
      if (edited < 0 && between()) {
        pending = edit(w);
        edited = i;
      }
      const tick = w.tick;
      const { rects } = h.frame(pending ? { [tick]: [pending] } : {}); // at 60 Hz, 1×, every other frame ticks
      if (w.tick > tick) pending = null;
      for (const r of rects) {
        if (r.a <= FAINT) continue;
        const near = Math.min(...prev.map((p) => gap(r, p)));
        worst = Math.max(worst, near);
      }
      prev = rects;
      if (edited >= 0 && i > edited + 60 * 20) break;
    }
    expect(edited).toBeGreaterThanOrEqual(0);
    expect(pending).toBeNull();
    expect(worst).toBeLessThanOrEqual(BOUND);
    return w;
  }
  const line = (w: World, i = 0) => w.lines[i]!.id;
  const id = (w: World, i: number) => w.stations[i]!.id;

  test('1. extending the far end', () => {
    check(1, 2, (w) => ({ t: 'line.extend', line: line(w), end: 'tail', stop: id(w, 6) }));
  });
  test('2. cutting the end behind it off', () => {
    check(1, 2, (w) => ({ t: 'line.truncate', line: line(w), end: 'head' }));
  });
  test('3. cutting off the end it is heading for: it finishes there, shunts and fades back in', () => {
    const w = check(2, 3, (w) => ({ t: 'line.truncate', line: line(w), end: 'tail' }));
    expect(w.trains[0]!.line).toBe(line(w));
  });
  test('4. removing the stop it is heading for', () => {
    check(1, 2, (w) => ({ t: 'line.removeStop', line: line(w), stop: id(w, 2) }));
  });
  test('5. a stop inserted into its leg: it finishes along the old track (a detour)', () => {
    check(1, 2, (w) => ({ t: 'line.insert', line: line(w), after: 1, stop: id(w, 4) }), 2);
  });
  test('6. deleting the line: it finishes the leg and fades out to the depot', () => {
    const w = check(1, 2, (w) => ({ t: 'line.delete', line: line(w) }));
    expect(w.trains.map((t) => t.line)).toEqual([line(w)]); // only line 2's train is left
  });
  test('7. closing the line into a loop', () => {
    check(1, 2, (w) => ({ t: 'line.extend', line: line(w), end: 'tail', stop: id(w, 0) }), 2);
  });
  test('8. a second line along the same stretch shifts it sideways', () => {
    check(1, 2, (w) => ({ t: 'line.create', stops: [id(w, 1), id(w, 2), id(w, 4)] }));
  });
  test('9. moved to another line: it fades out at its next stop and in on the new line', () => {
    const w = check(1, 2, (w) => ({
      t: 'train.move',
      train: w.trains[0]!.id,
      line: line(w, 1),
      near: id(w, 5),
    }));
    expect(w.trains.filter((t) => t.line === line(w, 1))).toHaveLength(2);
  });
  test('10. taken off: it fades out at its next stop', () => {
    const w = check(1, 2, (w) => ({ t: 'train.remove', train: w.trains[0]!.id }));
    expect(w.trains).toHaveLength(1);
  });
});
