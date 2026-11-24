import { beforeAll, describe, expect, test } from 'vitest';
import { legsFor } from '@/sim/line-geometry';
import { fixtureCity, makeWorld } from '@/sim/testing';
import { applyCommand } from '@/sim/commands';
import type { CityConfig, SimEvent, World } from '@/sim/types';
import { Camera } from '../camera';
import type { Motion, View } from '../renderer';
import { type CanvasTheme, css } from '../theme';
import { drySpans, offsetPolyline, skinPath, slice, wetSpans } from './crossings';
import { hitTest } from '@/input/hit';
import { lines, TAB_STEM, type TabPos, tabsFor } from './lines';
import { PulseSampler } from '@/features/pulse/sampler';

type Cmd = [string, ...number[]];
class FakePath {
  cmds: Cmd[] = [];
  moveTo(x: number, y: number) {
    this.cmds.push(['M', x, y]);
  }
  lineTo(x: number, y: number) {
    this.cmds.push(['L', x, y]);
  }
  rect() {}
  closePath() {}
  addPath(p: FakePath) {
    this.cmds.push(...p.cmds);
  }
}
beforeAll(() => {
  globalThis.Path2D = FakePath as unknown as typeof Path2D;
});

const rgb = (r: number) => ({ r, g: 0, b: 0, a: 1 });
const LINE_WIDTH = 7;
const baseTheme = {
  lines: Array.from({ length: 7 }, (_, i) => rgb(10 + i)),
  'text-1': rgb(1),
  'text-2': rgb(2),
  lineGlow: 0.14,
  linePatterns: false,
  lineWidth: LINE_WIDTH,
} as unknown as CanvasTheme;

interface Stroke {
  path: FakePath;
  style: string;
  width: number;
  alpha: number;
  dash: number[];
  join: string;
}

/** Draws frames through a fake context and records each stroke and each numeral. */
function harness(world: World, { zoom = 1, motion = 'reduced' as Motion, theme = baseTheme } = {}) {
  const camera = new Camera(world.city.bounds);
  camera.resize(world.city.bounds.w * zoom, world.city.bounds.h * zoom);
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
  let strokes: Stroke[] = [];
  let numerals: string[] = [];
  let spots: { s: string; x: number; y: number }[] = []; // where each numeral went
  let dash: number[] = [];
  const ctx = {
    lineWidth: 1,
    globalAlpha: 1,
    strokeStyle: '',
    lineJoin: 'miter',
    lineCap: 'butt',
    save() {},
    restore() {},
    clip() {},
    setLineDash: (d: number[]) => (dash = [...d]),
    stroke(path: FakePath) {
      strokes.push({
        path,
        style: this.strokeStyle,
        width: this.lineWidth,
        alpha: this.globalAlpha,
        dash,
        join: this.lineJoin,
      });
    },
    fillText: (s: string, x: number, y: number) => {
      numerals.push(s);
      spots.push({ s, x, y });
    },
  };
  const draw = lines();
  return {
    view,
    frame() {
      strokes = [];
      numerals = [];
      spots = [];
      draw(ctx as unknown as CanvasRenderingContext2D, world, view, theme, 0);
      return { strokes, numerals, spots };
    },
  };
}

const colour = (slot: number) => css(baseTheme.lines[slot]!);
/** A line's body strokes: its colour, the line width, one subpath (a tab is two). */
const body = (strokes: Stroke[], slot: number) =>
  strokes.filter(
    (s) =>
      s.style === colour(slot) && s.width === LINE_WIDTH && s.path.cmds.slice(1).every((c) => c[0] === 'L'),
  );

const city = (skin: CityConfig['crossingSkin'] = 'bridge'): CityConfig => ({
  ...fixtureCity(),
  crossingSkin: skin,
  maxLines: 7,
  start: { lines: 7, locos: 7, cars: 0, crossings: 7, interchanges: 0 },
});
/** Line 1 bends twice and crosses the river (x 560–600); line 2 shares its first pair. */
const twoLines = (skin?: CityConfig['crossingSkin']) =>
  makeWorld({
    city: city(skin),
    stations: [
      ['res', 100, 100],
      ['off', 300, 200],
      ['ret', 800, 300],
      ['res', 100, 500],
    ],
    lines: [
      [0, 1, 2],
      [0, 1, 3],
    ],
  });

describe('lines layer', () => {
  test('each line is one continuous stroke through every vertex, with round joins, so no join has a gap', () => {
    const w = twoLines();
    for (const zoom of [0.35, 1, 3]) {
      const { strokes } = harness(w, { zoom }).frame();
      for (const line of w.lines) {
        const [s, ...more] = body(strokes, line.slot);
        expect(more).toEqual([]);
        expect(s!.join).toBe('round');
        const pts = legsFor(w, line.id)!.pts;
        expect(s!.path.cmds.filter((c) => c[0] === 'M')).toHaveLength(1);
        expect(s!.path.cmds.flatMap((c) => c.slice(1))).toEqual([...pts]);
      }
    }
  });

  test('the glow is 2.6× the width at the theme alpha, and the theme can turn it off', () => {
    const w = twoLines();
    const glow = (theme: CanvasTheme) =>
      harness(w, { theme })
        .frame()
        .strokes.filter((s) => s.width === 2.6 * LINE_WIDTH);
    const on = glow(baseTheme);
    expect(on).toHaveLength(2);
    expect(on[0]!.alpha).toBeCloseTo(0.14);
    expect(glow({ ...baseTheme, lineGlow: 0 })).toEqual([]);
  });

  test("the width is the theme's: High Contrast's 8 units (A11Y-002)", () => {
    const widths = harness(twoLines(), { theme: { ...baseTheme, lineGlow: 0, lineWidth: 8 } })
      .frame()
      .strokes.filter((s) => s.style === colour(0))
      .map((s) => s.width);
    expect(widths.length).toBeGreaterThan(0);
    expect(new Set(widths)).toEqual(new Set([8]));
  });

  test('patterns: off by default; on with the setting or the theme; dashes constant on screen until zoom 1', () => {
    const w = twoLines(); // line 2 (Tide) is a 20, 16 dash
    const dashOf = (zoom: number, setting: boolean, theme = baseTheme) => {
      const h = harness(w, { zoom, theme });
      h.view.patterns = setting;
      return body(h.frame().strokes, 1)[0]!.dash;
    };
    expect(dashOf(1, false)).toEqual([]);
    expect(dashOf(1, true)).toEqual([20, 16]);
    expect(dashOf(1, false, { ...baseTheme, linePatterns: true })).toEqual([20, 16]);
    expect(dashOf(0.5, true)).toEqual([40, 32]); // twice the world units, the same on screen
    expect(dashOf(2, true)).toEqual([20, 16]); // grows with the line
  });

  test('tabs carry numerals from zoom 0.8: two per open line, none for a loop', () => {
    const w = twoLines();
    expect(harness(w, { zoom: 0.8 }).frame().numerals.sort()).toEqual(['1', '1', '2', '2']);
    expect(harness(w, { zoom: 0.79 }).frame().numerals).toEqual([]);
    const cvd = harness(w, { zoom: 0.3 }); // colour-blind mode: at every zoom (A11Y-002)
    cvd.view.numerals = true;
    expect(cvd.frame().numerals.sort()).toEqual(['1', '1', '2', '2']);
    const loop = makeWorld({
      city: city(),
      stations: [
        ['res', 100, 100],
        ['off', 300, 100],
        ['ret', 200, 300],
      ],
      lines: [[0, 1, 2]],
    });
    const ev: SimEvent[] = [];
    applyCommand(
      loop,
      { t: 'line.extend', line: loop.lines[0]!.id, end: 'tail', stop: loop.stations[0]!.id },
      ev,
    );
    expect(loop.lines[0]!.loop).toBe(true);
    expect(harness(loop, { zoom: 1 }).frame().numerals).toEqual([]);
  });

  test('two lines ending side by side: the later slot moves its tab out, drawn and grabbed there (UI-023)', () => {
    const w = twoLines(); // both lines start on the same pair, 8 units apart
    const [one, two] = w.lines.map((l) => tabsFor(w, l.id)![0]!) as [TabPos, TabPos];
    const stem = (t: TabPos, i: number) => {
      const pts = legsFor(w, w.lines[i]!.id)!.pts; // each line's own terminus, offset into its corridor
      return Math.hypot(t.x - pts[0]!, t.y - pts[1]!);
    };
    expect(Math.hypot(one.x - two.x, one.y - two.y)).toBeGreaterThanOrEqual(18);
    expect(stem(one, 0)).toBeCloseTo(TAB_STEM, 6);
    expect(stem(two, 1)).toBeCloseTo(2 * TAB_STEM, 6);
    // Line 1's numeral goes beside its crossbar, away from line 2's stem, which runs past it; line 2's stays beyond
    expect([one.side, two.side]).toEqual([expect.any(Number), 0]);
    expect(Math.abs(one.side)).toBe(1);
    const pts = legsFor(w, w.lines[1]!.id)!.pts;
    const offStem = (p: { x: number; y: number }) => {
      // distance from p to line 2's stem, its terminus to its crossbar
      const [ax, ay, dx, dy] = [pts[0]!, pts[1]!, two.x - pts[0]!, two.y - pts[1]!];
      const k = Math.min(1, Math.max(0, ((p.x - ax) * dx + (p.y - ay) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(ax + dx * k - p.x, ay + dy * k - p.y);
    };
    for (const zoom of [1, 0.3]) {
      const h = harness(w, { zoom });
      h.view.numerals = true; // colour-blind mode: numerals at every zoom, 11 CSS px, so 37 units across at 0.3
      const size = Math.max(13, 11 / zoom);
      const ones = h.frame().spots.filter((n) => n.s === '1');
      const head = ones.reduce((a, b) =>
        Math.hypot(b.x - one.x, b.y - one.y) < Math.hypot(a.x - one.x, a.y - one.y) ? b : a,
      );
      expect(offStem(head)).toBeGreaterThan(LINE_WIDTH / 2 + size / 2);
    }
    // Line 2's stem runs from its own terminus to its crossbar
    const stems = harness(w)
      .frame()
      .strokes.filter((s) => s.style === colour(1) && s.path.cmds.length === 4);
    expect(stems.some((s) => s.path.cmds[1]![1] === two.x && s.path.cmds[1]![2] === two.y)).toBe(true);
    for (const [t, line] of [
      [one, w.lines[0]!.id],
      [two, w.lines[1]!.id],
    ] as const)
      expect({ ...hitTest(w, t, 1, false) }).toEqual({ kind: 'tab', line, end: 'head' });
    // An end with nothing beside it keeps the usual stem
    const tail = tabsFor(w, w.lines[1]!.id)![1]!;
    const end = w.stations[3]!.pos;
    expect(Math.hypot(tail.x - end.x, tail.y - end.y)).toBeCloseTo(TAB_STEM, 6);
  });

  test('a line being edited is left out (the preview draws it as it will be), tabs and numerals too', () => {
    const w = twoLines();
    const h = harness(w);
    h.view.preview = { slot: 0, line: w.lines[0]!.id, path: [], band: [], target: null, invalid: false };
    const { strokes, numerals } = h.frame();
    expect(strokes.filter((s) => s.style === colour(0))).toEqual([]);
    expect(body(strokes, 1)).toHaveLength(1);
    expect(numerals).toEqual(['2', '2']);
  });

  test('a new line draws in along its length, then gets its end tab and skin; reduced motion shows it whole', () => {
    const w = twoLines();
    const full = legsFor(w, w.lines[0]!.id)!.pts.length / 2;
    const h = harness(w, { motion: 'full' });
    const first = h.frame();
    const partial = first.strokes.find((s) => s.style === colour(0) && s.width === LINE_WIDTH)!;
    expect(partial.path.cmds.length).toBeLessThan(full);
    expect(first.strokes.some((s) => s.style === css(baseTheme['text-2']))).toBe(false); // no bridge yet
    let last = first;
    for (let i = 0; i < 60; i++) last = h.frame();
    expect(body(last.strokes, 0)[0]!.path.cmds).toHaveLength(full);
    expect(last.strokes.some((s) => s.style === css(baseTheme['text-2']))).toBe(true);
    expect(body(harness(w).frame().strokes, 0)[0]!.path.cmds).toHaveLength(full);
  });

  test('a tunnel stops the line at each shore and runs it on dashed and faint under the water', () => {
    const w = twoLines('tunnel'); // line 1 crosses the river (x 560–600) on one horizontal leg
    const { strokes } = harness(w).frame();
    const ofLine = strokes.filter((s) => s.style === colour(0) && s.width === LINE_WIDTH);
    const land = ofLine.find((s) => s.alpha === 1)!;
    expect(land.path.cmds.filter((c) => c[0] === 'M')).toHaveLength(2); // before and after the river
    const xs = land.path.cmds.map((c) => c[1]);
    expect(xs).toContain(560 - LINE_WIDTH / 2); // its round cap ends on the shore
    expect(xs).toContain(600 + LINE_WIDTH / 2);
    const under = ofLine.find((s) => s.alpha === 0.6)!;
    expect(under.dash.length).toBeGreaterThan(0);
    expect(under.path.cmds.map((c) => [c[0], c[1]])).toEqual([
      ['M', 560 + LINE_WIDTH / 2],
      ['L', 600 - LINE_WIDTH / 2],
    ]);
  });

  test('picking a line dims the others to 40 % and draws it on top', () => {
    const w = twoLines();
    const h = harness(w);
    h.view.line = w.lines[0]!.id;
    const { strokes } = h.frame();
    const bodies = strokes.filter((s) => body([s], 0).length || body([s], 1).length);
    expect(bodies.at(-1)!.style).toBe(colour(0));
    expect(body(strokes, 1)[0]!.alpha).toBeCloseTo(0.4);
    expect(body(strokes, 0)[0]!.alpha).toBe(1);
  });

  test('Pulse: load widens a line to 1.8× and brightens it from 60 %; underused dims to 40 %; off changes nothing', () => {
    const w = twoLines();
    const h = harness(w);
    h.view.patterns = true; // line 2's dash stretches with it
    const plain = h.frame().strokes;
    const { load, underused } = h.view.pulse.sampler;
    load[0] = 1;
    load[1] = 0.5;
    h.view.pulse.on = true;
    const main = (strokes: Stroke[], slot: number) =>
      strokes.find(
        (s) => s.style === colour(slot) && s.path.cmds.slice(1).every((c) => c[0] === 'L') && s.alpha > 0.15,
      )!;
    let on = h.frame().strokes;
    expect(main(on, 0).width).toBeCloseTo(1.8 * LINE_WIDTH);
    expect(main(on, 0).alpha).toBeCloseTo(1);
    expect(main(on, 1).width).toBeCloseTo(1.4 * LINE_WIDTH);
    expect(main(on, 1).alpha).toBeCloseTo(0.8);
    expect(main(on, 1).dash).toEqual([28, 22.4]); // 20, 16 × 1.4
    underused[1] = 1;
    on = h.frame().strokes;
    expect(main(on, 1).alpha).toBeCloseTo(0.4);
    h.view.pulse.on = false;
    expect(h.frame().strokes).toEqual(plain);
  });
});

describe('crossing skins', () => {
  const river = fixtureCity().water;

  test('wetSpans finds the stretch over the river as distances along the line, joined across a bend', () => {
    expect(wetSpans([400, 300, 800, 300], [0, 400], river)).toEqual([[160, 200]]);
    const bend = [500, 300, 580, 300, 580, 400, 700, 400];
    const cum = [0, 80, 180, 300];
    expect(wetSpans(bend, cum, river)).toEqual([[60, 200]]);
    expect(slice(bend, cum, 60, 200)).toEqual([560, 300, 580, 300, 580, 400, 600, 400]);
    expect(wetSpans([0, 0, 100, 100], [0, 141], river)).toEqual([]);
  });

  test('drySpans are the rest of the line, cut back where they meet the water', () => {
    expect(drySpans([[160, 200]], 400, 3.5)).toEqual([
      [0, 156.5],
      [203.5, 400],
    ]);
    expect(drySpans([], 400, 3.5)).toEqual([[0, 400]]);
  });

  test('offsetPolyline keeps every leg the same distance away, corners included', () => {
    const out = offsetPolyline([0, 0, 100, 0, 100, 100], 10);
    // travelling east then south (y down): the left side is north, then east
    expect([...out]).toEqual([0, -10, 110, -10, 110, 100]);
  });

  test('a bridge has two rails per wet run; a tunnel a portal tick at each shore', () => {
    const runs = [slice([400, 300, 800, 300], [0, 400], 160, 200)];
    const bridge = skinPath(runs, 'bridge', 3.5) as unknown as FakePath;
    expect(bridge.cmds.filter((c) => c[0] === 'M')).toHaveLength(2);
    const tunnel = skinPath(runs, 'tunnel', 3.5) as unknown as FakePath;
    expect(tunnel.cmds).toEqual([
      ['M', 560, 292.5],
      ['L', 560, 307.5],
      ['M', 600, 307.5],
      ['L', 600, 292.5],
    ]);
    expect(skinPath([], 'bridge', 3.5)).toBeNull();
  });
});
