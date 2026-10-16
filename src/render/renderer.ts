// The frame pipeline (CANVAS-003, tech spec §8). Each frame clears to the land colour, draws the world layers in
// world units through the camera, then the screen layers in CSS pixels. The layers and their order are in
// layers/index.ts.
import type { Renderer } from '@/engine/game';
import { PulseSampler } from '@/features/pulse/sampler';
import { runEnded } from '@/sim/progression';
import type { Id, SimEvent, Vec, World } from '@/sim/types';
import type { Camera, Insets } from './camera';
import { LAYERS } from './layers';
import type { Chevron } from './layers/edge-indicators';
import { type CanvasTheme, css } from './theme';

export type Motion = 'full' | 'reduced';
const NO_EVENTS: readonly SimEvent[] = [];

/** What a layer knows about the frame besides the world. One object per renderer, updated in place. */
export interface View {
  readonly camera: Camera;
  /** Backing-store pixels per CSS pixel. */
  scale: number;
  /** 0–1: how far real time has got from the last tick towards the next. Moving things lerp by it. */
  alpha: number;
  /** Real seconds since the previous frame; channels step by it. */
  dt: number;
  /** Under 'reduced', channels snap and nothing pulses (design spec §7). */
  motion: Motion;
  /** The station under a hovering mouse or pen, from input. */
  hover: Id | null;
  /** The world point under a hovering mouse or pen, from input; absent or null with none. */
  pointer?: Vec | null;
  /** The station the player has picked, if any. */
  selected: Id | null;
  /** The line picked in the line strip: drawn on top, the others dimmed (CANVAS-006). */
  line: Id | null;
  /** The accessibility setting: every line shows its pattern (High Contrast turns them on whatever this says). */
  patterns: boolean;
  /** Colour-blind mode (A11Y-002): every terminus shows its line's number, at any zoom. */
  numerals: boolean;
  /** The line being drawn or edited, if any (INPUT-003, INPUT-004). */
  preview: LinePreview | null;
  /** Where a dragged locomotive, carriage, interchange or train would land, and whether it can (INPUT-005). */
  drop?: { at: Vec; ok: boolean } | null;
  /** What happened since the last frame, for render-only effects such as boarding and deliveries (CANVAS-008). */
  events: readonly SimEvent[];
  /** CSS px the HUD covers along each side; edge indicators stay inside them (CANVAS-009). */
  insets: Insets;
  /** The edge indicators drawn this frame, for input to hit (CANVAS-009). Written by their layer. */
  chevrons: Chevron[];
  /** Metro Pulse (PULSE-002..005). */
  pulse: PulseView;
}

/** What Pulse has measured, and what the player has switched on. */
export interface PulseView {
  /** Updated by the renderer before every frame, whether Pulse shows or not, so it has figures the moment it does. */
  readonly sampler: PulseSampler;
  /** Pulse is showing (P or the HUD button, PULSE-005). Waiting badges and bottleneck rings come with it. */
  on: boolean;
  /** The heat layer's switch: null until the player sets it, which means `theme.heat.shown`. */
  heat: boolean | null;
  /** Render quality has turned the heat layer off, whatever its switch says (PERF-005). */
  heatOff?: boolean;
  /** Line load's switch (PULSE-003). The Pulse panel turns layers the run hasn't unlocked off (PULSE-005). */
  load: boolean;
  /** The flow ribbons' switch (PULSE-004). */
  flows: boolean;
  /** The flow ribbon under the pointer, named, for the label layer to draw (PULSE-004). Written each frame. */
  label?: { text: string; at: Vec; alpha: number } | null;
}

/**
 * A line being drawn or edited: the path the command will build, the rubber band out to the pointer (a polyline),
 * and the station under the pointer. `line` is the line being edited, which the lines layer leaves out meanwhile.
 */
export interface LinePreview {
  slot: number;
  path: Vec[];
  band: Vec[];
  target: Id | null;
  line?: Id;
  /** The last step was refused: the preview is drawn in danger. */
  invalid: boolean;
}

/**
 * Draws one layer. World layers draw in world units, screen layers in CSS pixels. `t` is real seconds since the
 * renderer started, for pulses. Canvas state the layer changes is restored after it.
 */
export type Layer = (
  ctx: CanvasRenderingContext2D,
  world: Readonly<World>,
  view: View,
  theme: CanvasTheme,
  t: number,
) => void;
/** Makes a layer. Called once per renderer, so whatever a layer keeps (channels, cached paths) goes with its game. */
export type LayerFactory = () => Layer;
export type LayerList = { world: readonly LayerFactory[]; screen: readonly LayerFactory[] };

export interface GameRenderer extends Renderer {
  /** The frame's view; input writes `hover` and `selected` here. */
  readonly view: View;
  /** The canvas's CSS size, and backing pixels per CSS pixel, as GameCanvas reports them. */
  resize(cssW: number, cssH: number, scale: number): void;
  /** New colours or motion setting, used from the next frame. */
  setTheme(theme: CanvasTheme, motion: Motion): void;
  /** What render quality allows (PERF-005): the line glow, and the heat layer. */
  setQuality(q: { glow: boolean; heat: boolean }): void;
  dispose(): void;
}

export interface RendererOptions {
  camera: Camera;
  theme: CanvasTheme;
  motion: Motion;
  /** Tests pass their own. */
  layers?: LayerList;
}

export function createRenderer(canvas: HTMLCanvasElement, opts: RendererOptions): GameRenderer {
  const ctx = canvas.getContext('2d')!;
  const view: View = {
    camera: opts.camera,
    scale: 1,
    alpha: 0,
    dt: 0,
    motion: opts.motion,
    hover: null,
    selected: null,
    line: null,
    patterns: false,
    numerals: false,
    preview: null,
    drop: null,
    events: [],
    insets: { top: 0, right: 0, bottom: 0, left: 0 },
    chevrons: [],
    pulse: { sampler: new PulseSampler(), on: false, heat: null, load: true, flows: true },
  };
  const { world: worldMakers, screen: screenMakers } = opts.layers ?? LAYERS;
  let worldLayers = worldMakers.map((make) => make());
  let screenLayers = screenMakers.map((make) => make());
  let glow = true;
  let full = opts.theme; // as the tokens say
  let theme = full; // as drawn: without the glow when quality turns it off
  let backdrop = css(theme.land);
  let t = 0;
  let drawn: Readonly<World> | null = null;
  view.camera.snap = view.motion === 'reduced';

  const run = (layers: Layer[], world: Readonly<World>) => {
    for (const draw of layers) {
      ctx.save();
      draw(ctx, world, view, theme, t);
      ctx.restore();
    }
  };

  return {
    view,
    draw(world, alpha, dt, events = NO_EVENTS) {
      // A world other than the last one drawn (a replay seek, REPLAY-003) is drawn settled: every eased value lands
      // on this frame, as under reduced motion, so nothing pops, draws in or fades out from the old world.
      const motion = view.motion;
      if (drawn && world !== drawn) view.motion = 'reduced';
      drawn = world;
      view.alpha = alpha;
      view.dt = dt;
      view.events = events;
      view.pulse.sampler.update(world);
      if (!runEnded(world)) t += dt; // the end freezes the pulses
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = backdrop;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      view.camera.applyTo(ctx, view.scale);
      run(worldLayers, world);
      ctx.setTransform(view.scale, 0, 0, view.scale, 0, 0);
      run(screenLayers, world);
      view.motion = motion;
    },
    resize(cssW, cssH, scale) {
      view.scale = scale;
      view.camera.resize(cssW, cssH);
    },
    setTheme(next, motion) {
      full = next;
      theme = glow ? next : { ...next, lineGlow: 0 };
      backdrop = css(next.land);
      view.motion = motion;
      view.camera.snap = motion === 'reduced';
    },
    setQuality(q) {
      view.pulse.heatOff = !q.heat;
      if (q.glow === glow) return;
      glow = q.glow;
      theme = glow ? full : { ...full, lineGlow: 0 };
    },
    dispose() {
      worldLayers = [];
      screenLayers = [];
    },
  };
}
