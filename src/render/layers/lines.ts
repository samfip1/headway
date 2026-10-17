// Lines (CANVAS-006, design spec §8). Each line's path in its colour, `--line-width` units wide (8 in High Contrast)
// with round joins and caps, over a glow 2.6× as wide (`--line-glow` alpha, none in High Contrast). With patterns on
// (the accessibility setting, colour-blind mode, and always in High Contrast) each line also shows its own pattern,
// so no line needs its colour to be told apart. An open line ends in a T-bar tab at each terminus, numbered from
// zoom 0.8, or at every zoom in colour-blind mode (A11Y-002). Over water a line takes its city's
// crossing skin (crossings.ts). A new line draws in along its length; picking a line in the strip dims the rest.
// A line being edited is left out: the drag preview draws it as it will be.
//
// With Pulse on (PULSE-003, design spec §4.3) each line shows its load, the sampler's riders ÷ capacity: 1× to 1.8×
// as wide (its glow, tab and pattern with it) and 60 % to 100 % opaque; an underused line dims to 40 %. Both chase
// their targets on the same channels as the dimming, so Pulse eases in and out, and with it off they rest at 1.
//
// Paths are built once per netVersion. Per frame, only a line that is still drawing in builds a (partial) path.
import { CHASE_K } from '@/content/balance';
import { legsFor } from '@/sim/line-geometry';
import type { Id, World } from '@/sim/types';
import { ChannelMap } from '../channel';
import { LINE_PATTERNS } from '../line-styles';
import type { LayerFactory } from '../renderer';
import { type CanvasTheme, css } from '../theme';
import { drySpans, offsetPolyline, pathOf, skinPath, slice, type Span, wetSpans } from './crossings';

/** The glow's width, in line widths (the line's is `theme.lineWidth`). */
const GLOW_WIDTH = 2.6;
/** Double rail (Fern): two rails this wide, this far either side of the centre, as LineSwatch draws them. */
const RAIL_WIDTH = 2.5;
const RAIL_OFFSET = 3;
/** Sleepers (Saffron): ticks this wide and long, one per period, in pattern px. */
const SLEEPER = { width: 2, length: 14, period: 10 };
/** Tunnel: how a line shows under water. Lines without a dash of their own take this one (pattern px). */
const TUNNEL_ALPHA = 0.6;
const TUNNEL_DASH = [8, 16];
/** Bridge rails, CSS px so they stay hairlines. They go under the lines, so in a corridor only the outer two show. */
const RAIL_PX = 1.5;
/** Portal ticks, world units: over the lines, heavy enough to read as a structure rather than the shoreline. */
const PORTAL_WIDTH = 2.5;
/** Terminus tab: the stem out from the station, half the crossbar, both world units. */
export const TAB_STEM = 22;
const TAB_HALF = 9;
/** Numerals: shown from this zoom; their size in world units, and never under this many CSS px. */
const NUMERAL_ZOOM = 0.8;
const NUMERAL_SIZE = 13;
const NUMERAL_MIN_PX = 11;
/** The dimming of lines not picked (§4.3's 40 %). */
export const DIM = 0.4;
/** Pulse load (§4.3): extra width at a full line, and the opacity of an empty one. */
export const LOAD_WIDTH = 0.8;
export const LOAD_ALPHA = 0.6;

/** Some stretches of a line, as its centre and, for a double-rail pattern, its rails. */
interface Shape {
  centre: Path2D;
  rails: Path2D | null;
}

interface Drawn {
  id: Id;
  slot: number;
  xy: Float64Array;
  cum: Float64Array;
  skin: Path2D | null;
  /** Termini of an open line, start then end: where the tab's crossbar sits, the outward direction, and which
   *  side of the crossbar its numeral goes (0: beyond it; see TabPos). */
  tabs: (TabPos & { path: Path2D })[];
  /** What to stroke once drawn in. */
  whole: Strokes;
  // This frame: draw-in progress (0–1), alpha (dimming and Pulse), width factor (Pulse), and what to stroke
  p: number;
  a: number;
  w: number;
  now: Strokes;
}
/** On land (the whole line, unless the city tunnels), under water (tunnels only), and the glow. */
type Strokes = { land: Shape; water: Shape | null; glow: Path2D };

/**
 * A tab: where its crossbar sits (`x`, `y`) and the outward direction (`ux`, `uy`). `side` is where its numeral
 * goes: 0 beyond the crossbar, or ±1 beside it, along (−uy, ux) or the other way, when another line's tab has been
 * moved out past it (the numeral then keeps clear of that line's stem at any zoom).
 */
export type TabPos = { x: number; y: number; ux: number; uy: number; side: number };

/** Where a tab's crossbar sits at the usual stem length, and the outward direction. */
function tabOf(xy: Float64Array, end: 'head' | 'tail'): TabPos {
  const at = end === 'head' ? 0 : xy.length - 2;
  const from = end === 'head' ? 2 : xy.length - 4;
  const dx = xy[at]! - xy[from]!;
  const dy = xy[at + 1]! - xy[from + 1]!;
  const l = Math.hypot(dx, dy);
  const ux = dx / l;
  const uy = dy / l;
  return { x: xy[at]! + ux * TAB_STEM, y: xy[at + 1]! + uy * TAB_STEM, ux, uy, side: 0 };
}

/** Crossbars closer than this would print over each other and over each other's numerals. */
const TAB_CLEAR = 2 * TAB_HALF;
const tabCache = new WeakMap<Readonly<World>, { version: number; tabs: Map<Id, readonly TabPos[]> }>();

/**
 * An open line's tabs, head then tail; undefined for a loop. Lines are placed in slot order, and a tab that would
 * land on one placed before it (two lines ending side by side) moves out a stem at a time until it is clear, and
 * the one it passes puts its numeral beside its crossbar, away from the stem going past (UI-023). The renderer and
 * hit testing both read this, so a tab is grabbed where it is drawn.
 */
export function tabsFor(w: Readonly<World>, id: Id): readonly TabPos[] | undefined {
  let c = tabCache.get(w);
  if (!c || c.version !== w.netVersion) {
    const tabs = new Map<Id, readonly TabPos[]>();
    const placed: TabPos[] = [];
    for (const line of [...w.lines].sort((a, b) => a.slot - b.slot)) {
      const g = legsFor(w as World, line.id);
      if (line.loop || !g || g.pts.length < 4) continue;
      const pair = (['head', 'tail'] as const).map((end) => {
        const t = tabOf(g.pts, end);
        for (let o; (o = placed.find((o) => Math.hypot(o.x - t.x, o.y - t.y) < TAB_CLEAR));) {
          // Which side of o the stem goes past: o's numeral goes to the other (either, if they're in line)
          o.side ||= (t.x - o.x) * -o.uy + (t.y - o.y) * o.ux > 0 ? -1 : 1;
          t.x += t.ux * TAB_STEM;
          t.y += t.uy * TAB_STEM;
        }
        placed.push(t);
        return t;
      });
      tabs.set(line.id, pair);
    }
    c = { version: w.netVersion, tabs };
    tabCache.set(w, c);
  }
  return c.tabs.get(id);
}

function shape(xy: Float64Array, cum: Float64Array, spans: readonly Span[], double: boolean): Shape {
  const parts = spans.map(([a, b]) => slice(xy, cum, a, b));
  return {
    centre: pathOf(...parts),
    rails: double
      ? pathOf(...parts.flatMap((p) => [offsetPolyline(p, RAIL_OFFSET), offsetPolyline(p, -RAIL_OFFSET)]))
      : null,
  };
}

function build(world: Readonly<World>, width: number): Drawn[] {
  const { water, crossingSkin } = world.city;
  const out: Drawn[] = [];
  for (const line of world.lines) {
    const g = legsFor(world as World, line.id);
    if (!g || g.pts.length < 4) continue;
    const { pts: xy, cum } = g;
    const len = cum[cum.length - 1]!;
    const double = !!LINE_PATTERNS[line.slot]?.double;
    const wet = wetSpans(xy, cum, water);
    // A tunnel stops the line where it meets the water (its round cap ends on the shore) and runs it on underneath
    const tunnel = crossingSkin === 'tunnel' && wet.length > 0;
    const half = width / 2;
    const land = shape(xy, cum, tunnel ? drySpans(wet, len, half) : [[0, len]], double);
    const under = wet.map(([a, b]): Span => [a + half, b - half]).filter(([a, b]) => b > a);
    const tabs: Drawn['tabs'] = [];
    tabsFor(world, line.id)?.forEach(({ x, y, ux, uy, side }, i) => {
      const at = i === 0 ? 0 : xy.length - 2; // the stem runs from the terminus, however far out the tab sits
      const path = new Path2D();
      path.moveTo(xy[at]!, xy[at + 1]!);
      path.lineTo(x, y);
      path.moveTo(x - uy * TAB_HALF, y + ux * TAB_HALF);
      path.lineTo(x + uy * TAB_HALF, y - ux * TAB_HALF);
      tabs.push({ x, y, ux, uy, side, path });
    });
    const whole: Strokes = {
      land,
      water: tunnel && under.length ? shape(xy, cum, under, double) : null,
      glow: tunnel ? shape(xy, cum, drySpans(wet, len, (GLOW_WIDTH * width) / 2), false).centre : land.centre,
    };
    out.push({
      id: line.id,
      slot: line.slot,
      xy,
      cum,
      whole,
      skin: skinPath(
        wet.map(([a, b]) => slice(xy, cum, a, b)),
        crossingSkin,
        half,
      ),
      tabs,
      p: 0,
      a: 1,
      w: 1,
      now: whole,
    });
  }
  return out;
}

export const lines: LayerFactory = () => {
  const drawIn = new ChannelMap<Id>(CHASE_K.enter);
  const dims = new ChannelMap<Id>(CHASE_K.emphasis, 1);
  const widths = new ChannelMap<Id>(CHASE_K.emphasis, 1);
  let built: Drawn[] = [];
  let forWorld: Readonly<World> | null = null;
  let version = -1;
  let forTheme: CanvasTheme | null = null;
  let colours: string[] = [];
  let skinInk = '';
  let textInk = '';
  const order: Drawn[] = []; // reused each frame
  // Pattern dashes in world units for the current zoom.
  let dashZoom = NaN;
  const dashes = LINE_PATTERNS.map((p) => [...p.dash]);
  const tunnelDash = [...TUNNEL_DASH];
  const sleeperDash = [0, 0];
  const wide: number[] = []; // a dash stretched with its Pulse width, so round caps don't close the gaps
  const widen = (dash: number[], f: number) => {
    wide.length = dash.length;
    for (let i = 0; i < dash.length; i++) wide[i] = dash[i]! * f;
    return wide;
  };

  return (
    ctx,
    world,
    { camera, dt, motion, line: picked, patterns: setting, numerals, preview, pulse },
    theme,
  ) => {
    if (world !== forWorld || world.netVersion !== version || theme.lineWidth !== forTheme?.lineWidth) {
      built = build(world, theme.lineWidth);
      forWorld = world;
      version = world.netVersion;
    }
    if (theme !== forTheme) {
      colours = theme.lines.map((c) => css(c));
      skinInk = css(theme['text-2']);
      textInk = css(theme['text-1']);
      forTheme = theme;
    }
    const zoom = camera.zoom;
    if (zoom !== dashZoom) {
      // Constant on screen while zoomed out; at zoom 1 and in, they scale with the 7-unit line, so round caps never
      // swallow the gaps. A 0-length dash is a dot: 0.01 makes sure every browser draws its caps.
      const f = Math.max(1, 1 / zoom);
      LINE_PATTERNS.forEach((p, i) => p.dash.forEach((d, j) => (dashes[i]![j] = Math.max(d, 0.01) * f)));
      TUNNEL_DASH.forEach((d, j) => (tunnelDash[j] = d * f));
      sleeperDash[0] = SLEEPER.width * f;
      sleeperDash[1] = (SLEEPER.period - SLEEPER.width) * f;
      dashZoom = zoom;
    }
    const patternsOn = setting || theme.linePatterns;
    const { load, underused } = pulse.sampler;
    const loadOn = pulse.on && pulse.load;

    order.length = 0;
    let last: Drawn | null = null; // the picked line goes on top
    for (const d of built) {
      const pr = drawIn.get(d.id);
      if (pr.target === 0) pr.target = 1; // just appeared
      d.p = pr.step(dt, motion);
      if (d.p > 0.999) d.p = 1;
      const dim = dims.get(d.id);
      const full = Math.min(1, load[d.slot]!);
      const shown = !loadOn ? 1 : underused[d.slot] ? DIM : LOAD_ALPHA + (1 - LOAD_ALPHA) * full;
      dim.target = Math.min(picked === null || picked === d.id ? 1 : DIM, shown);
      d.a = dim.step(dt, motion);
      const width = widths.get(d.id);
      width.target = loadOn ? 1 + LOAD_WIDTH * full : 1;
      d.w = width.step(dt, motion);
      if (d.p === 1) d.now = d.whole;
      else {
        // Drawing in: the line so far, plain; its tunnel and skin come once it is whole
        const part = shape(d.xy, d.cum, [[0, d.cum[d.cum.length - 1]! * d.p]], !!d.whole.land.rails);
        d.now = { land: part, water: null, glow: part.centre };
      }
      if (d.id === preview?.line) continue; // being edited: the preview shows it as it will be
      if (d.id === picked) last = d;
      else order.push(d);
    }
    if (last) order.push(last);
    drawIn.sweep();
    dims.sweep();
    widths.sweep();

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const stroke = (d: Drawn, s: Shape, under: boolean) => {
      const pattern = LINE_PATTERNS[d.slot]!;
      ctx.strokeStyle = colours[d.slot]!;
      ctx.globalAlpha = d.a * (under ? TUNNEL_ALPHA : 1);
      const dash = patternsOn && pattern.dash.length ? dashes[d.slot]! : under ? tunnelDash : null;
      ctx.setLineDash(dash ? widen(dash, d.w) : []);
      if (patternsOn && s.rails) {
        ctx.lineWidth = RAIL_WIDTH * d.w;
        ctx.stroke(s.rails);
      } else {
        ctx.lineWidth = theme.lineWidth * d.w;
        ctx.stroke(s.centre);
      }
      if (patternsOn && pattern.ticks && !under) {
        ctx.lineCap = 'butt';
        ctx.lineWidth = SLEEPER.length * d.w;
        ctx.setLineDash(sleeperDash);
        ctx.stroke(s.centre);
        ctx.lineCap = 'round';
      }
    };
    // A line's crossing skin shows once it has fully drawn in
    const skins = (width: number) => {
      ctx.setLineDash([]);
      ctx.strokeStyle = skinInk;
      ctx.lineWidth = width;
      for (const d of order) {
        if (!d.skin || d.p < 1) continue;
        ctx.globalAlpha = d.a;
        ctx.stroke(d.skin);
      }
    };
    const tunnels = world.city.crossingSkin === 'tunnel';

    if (theme.lineGlow > 0) {
      for (const d of order) {
        ctx.lineWidth = GLOW_WIDTH * theme.lineWidth * d.w;
        ctx.strokeStyle = colours[d.slot]!;
        ctx.globalAlpha = theme.lineGlow * d.a;
        ctx.stroke(d.now.glow);
      }
    }
    if (!tunnels) skins(RAIL_PX / zoom); // under the lines
    for (const d of order) stroke(d, d.now.land, false);
    for (const d of order) if (d.now.water) stroke(d, d.now.water, true);
    if (tunnels) skins(PORTAL_WIDTH); // over them

    // Tabs: the start one from the first frame, the end one once the line has drawn in
    ctx.setLineDash([]);
    for (const d of order) {
      ctx.globalAlpha = d.a;
      ctx.lineWidth = theme.lineWidth * d.w;
      ctx.strokeStyle = colours[d.slot]!;
      for (let i = 0; i < d.tabs.length; i++) if (i === 0 || d.p === 1) ctx.stroke(d.tabs[i]!.path);
    }
    if (numerals || zoom >= NUMERAL_ZOOM) {
      const size = Math.max(NUMERAL_SIZE, NUMERAL_MIN_PX / zoom);
      ctx.font = `600 ${size}px "Overpass Variable", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = textInk;
      for (const d of order) {
        const clear = (theme.lineWidth * d.w) / 2 + size * 0.7; // past the crossbar's stroke
        ctx.globalAlpha = d.a;
        for (let i = 0; i < d.tabs.length; i++) {
          const { x, y, ux, uy, side } = d.tabs[i]!;
          if (i > 0 && d.p < 1) continue;
          // Beyond the crossbar, or beside its end when another line's stem runs past
          const out = side ? 0 : clear;
          const by = side * (TAB_HALF + clear);
          ctx.fillText(String(d.slot + 1), x + ux * out - uy * by, y + uy * out + ux * by);
        }
      }
    }
  };
};
