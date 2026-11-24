import { beforeAll, describe, expect, test } from 'vitest';
import { FX_S, INTERCHANGE_CAPACITY, STATION_CAPACITY } from '@/content/balance';
import { makeWorld } from '@/sim/testing';
import type { SimEvent, Symbol, World } from '@/sim/types';
import { Camera } from '../camera';
import type { Motion, View } from '../renderer';
import { glyphPath } from '../symbols';
import { type CanvasTheme, css } from '../theme';
import { GLYPH, PER_ROW, passengers } from './passengers';
import { PulseSampler } from '@/features/pulse/sampler';

beforeAll(() => {
  globalThis.Path2D ??= class {} as typeof Path2D; // glyph paths are compared, never drawn
});

const rgba = (r: number) => ({ r, g: 0, b: 0, a: 1 });
const theme = { land: rgba(1), 'text-1': rgba(2), danger: rgba(3) } as unknown as CanvasTheme;
const INK = css(rgba(2));
const DANGER = css(rgba(3));

type Glyph = { x: number; y: number; size: number; style: unknown; path: unknown };
type Frame = { glyphs: Glyph[]; rects: { style: unknown }[]; texts: { text: string; style: unknown }[] };

/** Draws frames into a fake context, recording each glyph (centre and size, from fillGlyph's transform), pill and text. */
function harness(w: World, { zoom = 1, motion = 'full' as Motion } = {}) {
  let f: Frame = { glyphs: [], rects: [], texts: [] };
  let m = [1, 0, 0, 1, 0, 0];
  const ctx = {
    fillStyle: '' as unknown,
    font: '',
    textAlign: '',
    textBaseline: '',
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    setTransform: (...a: number[]) => (m = a.length === 6 ? a : [1, 0, 0, 1, 0, 0]),
    beginPath() {},
    roundRect() {
      f.rects.push({ style: this.fillStyle });
    },
    measureText: (s: string) => ({ width: 6 * s.length }),
    fillText(text: string) {
      f.texts.push({ text, style: this.fillStyle });
    },
    fill(path?: unknown) {
      if (path)
        f.glyphs.push({
          x: m[4]! + m[0]! * 12,
          y: m[5]! + m[0]! * 12,
          size: m[0]! * 24,
          style: this.fillStyle,
          path,
        });
    },
  };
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
  const draw = passengers();
  return {
    frame(events: SimEvent[] = []): Frame {
      f = { glyphs: [], rects: [], texts: [] };
      view.events = events;
      draw(ctx as unknown as CanvasRenderingContext2D, w, view, theme, 0);
      return f;
    },
  };
}

const DESTS: Symbol[] = ['off', 'ret', 'hos', 'uni', 'sta', 'air', 'prk', 'hbr', 'off'];
function stationWith(n: number, { x = 100, interchange = false } = {}) {
  const w = makeWorld({ stations: [['res', x, 100]] });
  const s = w.stations[0]!;
  s.interchange = interchange;
  for (let i = 0; i < n; i++)
    s.waiting.push({ id: w.nextId++, dest: DESTS[i % DESTS.length]!, origin: s.id, bornTick: 0 });
  return { w, s };
}

describe('queues', () => {
  test('each passenger is its destination’s glyph, in rows of 6 to the right, the first row level with the station', () => {
    const { w, s } = stationWith(9);
    const { glyphs } = harness(w).frame();
    expect(glyphs.map((g) => g.path)).toEqual(s.waiting.map((p) => glyphPath(p.dest))); // shape, not colour
    expect(glyphs.every((g) => g.size === GLYPH && g.x > 100)).toBe(true);
    expect(glyphs[0]!.y).toBe(100);
    expect(new Set(glyphs.slice(0, PER_ROW).map((g) => g.y)).size).toBe(1);
    expect(glyphs[PER_ROW]!.y).toBeGreaterThan(100);
    expect(glyphs[PER_ROW]!.x).toBe(glyphs[0]!.x);
  });

  test('near the map’s right edge the queue goes on the left', () => {
    const { w } = stationWith(3, { x: 990 });
    expect(
      harness(w)
        .frame()
        .glyphs.every((g) => g.x < 990),
    ).toBe(true);
  });

  test('past capacity: drawn in danger on a plate; an interchange holds 18', () => {
    const { w } = stationWith(STATION_CAPACITY + 3);
    const { glyphs, rects } = harness(w).frame();
    expect(glyphs.map((g) => g.style)).toEqual([
      ...Array(STATION_CAPACITY).fill(INK),
      DANGER,
      DANGER,
      DANGER,
    ]);
    expect(rects).toHaveLength(1); // one plate, under the overflow row
    const big = stationWith(INTERCHANGE_CAPACITY + 2, { interchange: true });
    const f = harness(big.w).frame();
    expect(f.glyphs.filter((g) => g.style === DANGER)).toHaveLength(2);
    expect(f.glyphs[0]!.x).toBeGreaterThan(stationWith(1).w.stations[0]!.pos.x + 9 + 4 + 6 / 2); // past the ring
  });

  test('glyphs stay 6 px across down to zoom 0.5; below that each queue is a count badge', () => {
    const { w } = stationWith(9);
    expect(harness(w, { zoom: 0.5 }).frame().glyphs[0]!.size).toBe(12);
    const low = harness(w, { zoom: 0.45 }).frame();
    expect(low.glyphs).toEqual([]);
    expect(low.texts).toEqual([{ text: '9', style: css(rgba(1)) }]);
    expect(low.rects.map((r) => r.style)).toEqual([DANGER]); // overflowing
    const calm = stationWith(4);
    expect(
      harness(calm.w, { zoom: 0.45 })
        .frame()
        .rects.map((r) => r.style),
    ).toEqual([INK]);
  });

  test('a new passenger pops in; those already waiting, and anyone under reduced motion, do not', () => {
    const { w, s } = stationWith(2);
    const h = harness(w);
    expect(h.frame().glyphs.map((g) => g.size)).toEqual([GLYPH, GLYPH]);
    s.waiting.push({ id: w.nextId++, dest: 'ret', origin: s.id, bornTick: 0 });
    const sizes: number[] = [];
    for (let i = 0; i < 30; i++) sizes.push(h.frame().glyphs[2]?.size ?? 0);
    expect(sizes[0]).toBeLessThan(GLYPH / 2);
    expect(sizes.every((v, i) => i === 0 || v >= sizes[i - 1]!)).toBe(true);
    expect(sizes.at(-1)).toBeCloseTo(GLYPH, 1);
    const r = stationWith(2);
    const still = harness(r.w, { motion: 'reduced' });
    still.frame();
    r.s.waiting.push({ id: r.w.nextId++, dest: 'ret', origin: r.s.id, bornTick: 0 });
    expect(still.frame().glyphs[2]!.size).toBe(GLYPH);
  });
});

describe('boarding and alighting flies', () => {
  const ev = (e: 'boarded' | 'alighted', train: number, station: number, n: number): SimEvent =>
    ({ tick: 0, e, train, station, n }) as SimEvent;
  const world = () => {
    const w = makeWorld({
      stations: [
        ['res', 100, 100],
        ['off', 300, 100],
      ],
      lines: [[0, 1]],
    });
    const s = w.stations[0]!;
    const t = w.trains[0]!;
    return { w, s, t };
  };

  test('boarding: each glyph flies from where it waited into the train at the station, then is gone', () => {
    const { w, s, t } = world();
    s.waiting.push({ id: w.nextId++, dest: 'ret', origin: s.id, bornTick: 0 });
    s.waiting.push({ id: w.nextId++, dest: 'off', origin: s.id, bornTick: 0 });
    const h = harness(w);
    const slot1 = h.frame().glyphs[1]!.x;
    t.riders.push(s.waiting.pop()!); // the second boards; the first stays
    const first = h.frame([ev('boarded', t.id, s.id, 1)]).glyphs;
    expect(first).toHaveLength(2); // the one still waiting, and the one in the air
    const fly = first[1]!;
    expect(fly.path).toBe(glyphPath('off'));
    expect(fly.x).toBeLessThan(slot1); // under way from its own slot, not slot 0
    expect(fly.x).toBeGreaterThan(first[0]!.x - 3);
    let last = fly.x;
    for (let i = 0; i < Math.ceil(FX_S.fly * 60) - 2; i++) {
      const g = h.frame().glyphs[1]!;
      expect(g.x).toBeLessThan(last); // heading for the station
      last = g.x;
    }
    for (let i = 0; i < 3; i++) h.frame();
    expect(h.frame().glyphs).toHaveLength(1);
  });

  test('alighting: they land at the front of the queue, held back from it until they arrive', () => {
    const { w, s, t } = world();
    s.waiting.push({ id: w.nextId++, dest: 'ret', origin: s.id, bornTick: 0 }); // just got off, at the front
    s.waiting.push({ id: w.nextId++, dest: 'hos', origin: s.id, bornTick: 0 });
    const h = harness(w);
    const settled = harness(w).frame().glyphs[0]!; // where the front of the queue is
    const f = h.frame([ev('alighted', t.id, s.id, 1)]).glyphs;
    expect(f.map((g) => g.path)).toEqual([glyphPath('hos'), glyphPath('ret')]); // the queue without it, then it
    expect(f[1]!.x).toBeLessThan(settled.x);
    for (let i = 0; i < Math.ceil(FX_S.fly * 60) + 1; i++) h.frame();
    expect(h.frame().glyphs.map((g) => [g.path, g.x])).toEqual([
      [glyphPath('ret'), settled.x],
      [glyphPath('hos'), expect.any(Number)],
    ]);
  });

  test('two events at one station in a frame fill the front in turn; reduced motion has no flies', () => {
    const { w, s, t } = world();
    for (const d of ['ret', 'hos', 'uni'] as const)
      s.waiting.push({ id: w.nextId++, dest: d, origin: s.id, bornTick: 0 });
    const ends = harness(w)
      .frame()
      .glyphs.map((g) => g.x);
    const h = harness(w);
    h.frame([ev('alighted', t.id, s.id, 1), ev('alighted', t.id, s.id, 1)]);
    for (let i = 0; i < 6; i++) h.frame();
    const landing = h.frame().glyphs.slice(1); // 8 frames in (0.13 s): the third still queued, then the two flies
    expect(landing.map((g, k) => Math.abs(g.x - ends[k]!) < 1)).toEqual([true, true]); // nearly at slots 0 and 1
    const still = harness(w, { motion: 'reduced' });
    expect(still.frame([ev('alighted', t.id, s.id, 2)]).glyphs).toHaveLength(3);
  });
});
