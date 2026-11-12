// Pulse flow ribbons (PULSE-004, product spec F1). With Pulse on, the sampler's top flows (at most FLOWS
// origin–destination pairs, by new passengers a minute) are drawn along the route their passengers ride: thin
// --text-1 ribbons cased in --land, so they read on any line colour, over the lines, as wide as their flow against
// the busiest, with dashes running from origin to destination. Under reduced motion the dashes hold still and arrowheads show the way. A mouse or pen over a ribbon
// names it, "Elm Road → Office · 34/min", on a plate drawn in screen space by pulseFlowLabel. Fades over --dur-fade.
import { type FlowPath, flowPath } from '@/features/pulse/paths';
import { FLOWS, NSYM } from '@/features/pulse/sampler';
import { SYMBOLS } from '@/sim/city';
import { DISTRICT_NAMES, stationName } from '@/sim/names';
import type { Vec, World } from '@/sim/types';
import type { LayerFactory } from '../renderer';
import { type CanvasTheme, css } from '../theme';

/** World units: the busiest ribbon's width. CSS px: the narrowest any ribbon gets. */
const WIDTH = 5;
const MIN_PX = 1.5;
/** World units: dash and gap, and how far the dashes run in a second. */
const DASH = [10, 8];
const SPEED = 30;
const ALPHA = 0.55;
/** CSS px of --land each side of a ribbon and round each arrowhead. */
const CASING_PX = 1;
const HOVER_ALPHA = 0.9;
/** Reduced motion: an arrowhead every ARROW_GAP world units along a ribbon, ARROW times its width (or ARROW_PX). */
const ARROW_GAP = 140;
const ARROW = 2.2;
const ARROW_PX = 4;
/** CSS px from a ribbon that still counts as over it: tighter than the 22 px pick radius, since ribbons ride on lines. */
const HOVER_PX = 10;
/** The label: CSS px for its numerals, its padding, and its offset up and right of the pointer. */
const TEXT_PX = 12;
const PAD = 6;
const OFFSET = 14;
const PLATE_ALPHA = 0.9;
const FONT = '"Overpass Variable", system-ui, sans-serif';

/** What a hovered ribbon says: where its passengers start, where they're going, how many start a minute. */
export function flowLabel(w: Readonly<World>, key: number, rate: number): string {
  const origin = w.stations.find((s) => s.id === ((key / NSYM) | 0));
  const from = origin ? stationName(w.seed, origin) : '?';
  return `${from} → ${DISTRICT_NAMES[SYMBOLS[key % NSYM]!]} · ${rate < 10 ? rate.toFixed(1) : Math.round(rate)}/min`;
}

/** The squared distance from (x, y) to the path. */
function dist2(p: FlowPath, x: number, y: number): number {
  const q = p.pts;
  let best = Infinity;
  for (let i = 0; i + 3 < q.length; i += 2) {
    const dx = q[i + 2]! - q[i]!;
    const dy = q[i + 3]! - q[i + 1]!;
    const l2 = dx * dx + dy * dy;
    const k = l2 ? Math.min(1, Math.max(0, ((x - q[i]!) * dx + (y - q[i + 1]!) * dy) / l2)) : 0;
    const ex = q[i]! + dx * k - x;
    const ey = q[i + 1]! + dy * k - y;
    best = Math.min(best, ex * ex + ey * ey);
  }
  return best;
}

/** Adds an arrowhead to the current path, `d` along `p`, pointing the way it runs. */
function arrow(ctx: CanvasRenderingContext2D, p: FlowPath, d: number, size: number): void {
  let v = 0;
  while (v + 2 < p.cum.length && p.cum[v + 1]! < d) v++;
  const x0 = p.pts[v * 2]!;
  const y0 = p.pts[v * 2 + 1]!;
  const len = p.cum[v + 1]! - p.cum[v]!;
  if (!len) return;
  const ux = (p.pts[v * 2 + 2]! - x0) / len;
  const uy = (p.pts[v * 2 + 3]! - y0) / len;
  const x = x0 + ux * (d - p.cum[v]!);
  const y = y0 + uy * (d - p.cum[v]!);
  ctx.moveTo(x + ux * size, y + uy * size);
  ctx.lineTo(x - ux * size - uy * size * 0.8, y - uy * size + ux * size * 0.8);
  ctx.lineTo(x - ux * size + uy * size * 0.8, y - uy * size - ux * size * 0.8);
  ctx.closePath();
}

export const pulseFlows: LayerFactory = () => {
  let shown = 0; // opacity, 0–1
  let forTheme: CanvasTheme | null = null;
  let ink = '';
  let casing = '';
  const paths: (FlowPath | null)[] = Array.from({ length: FLOWS }, () => null);
  const widths = new Float64Array(FLOWS);

  return (ctx, world, view, theme, t) => {
    const { camera, dt, pulse, pointer } = view;
    const step = theme.fade > 0 ? dt / theme.fade : 1;
    shown = Math.min(1, Math.max(0, shown + (pulse.on && pulse.flows ? step : -step)));
    pulse.label = null;
    if (shown === 0) return;
    if (theme !== forTheme) {
      ink = css(theme['text-1']);
      casing = css(theme.land);
      forTheme = theme;
    }
    const { flows, flowRate } = pulse.sampler;
    const top = flowRate[0]!;
    let hovered = -1;
    let near = Infinity;
    for (let r = 0; r < FLOWS; r++) {
      const p = (paths[r] = flows[r]! < 0 || !(top > 0) ? null : flowPath(world as World, flows[r]!));
      widths[r] = Math.max(WIDTH * (flowRate[r]! / top), MIN_PX / camera.zoom);
      if (!p || !pointer) continue;
      const d = dist2(p, pointer.x, pointer.y);
      if (d <= (HOVER_PX / camera.zoom + widths[r]! / 2) ** 2 && d < near) [hovered, near] = [r, d];
    }
    const still = view.motion === 'reduced';
    const edge = (2 * CASING_PX) / camera.zoom;
    ctx.fillStyle = ink;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'butt';
    ctx.lineDashOffset = still ? 0 : -((t * SPEED) % (DASH[0]! + DASH[1]!));
    for (let r = FLOWS - 1; r >= 0; r--) {
      const p = paths[r];
      if (!p) continue;
      const width = widths[r]!;
      ctx.globalAlpha = shown * (r === hovered ? HOVER_ALPHA : ALPHA);
      ctx.beginPath();
      ctx.moveTo(p.pts[0]!, p.pts[1]!);
      for (let i = 2; i < p.pts.length; i += 2) ctx.lineTo(p.pts[i]!, p.pts[i + 1]!);
      ctx.setLineDash(DASH);
      for (const [style, w] of [
        [casing, width + edge],
        [ink, width],
      ] as const) {
        ctx.strokeStyle = style;
        ctx.lineWidth = w;
        ctx.stroke();
      }
      if (still) {
        const size = Math.max(width * ARROW, ARROW_PX / camera.zoom);
        const len = p.cum[p.cum.length - 1]!;
        ctx.beginPath();
        for (let d = Math.min(ARROW_GAP, len) / 2; d < len; d += ARROW_GAP) arrow(ctx, p, d, size);
        ctx.setLineDash([]);
        ctx.strokeStyle = casing;
        ctx.lineWidth = edge;
        ctx.stroke();
        ctx.fill();
      }
    }
    if (hovered >= 0 && pointer) {
      pulse.label = {
        text: flowLabel(world, flows[hovered]!, flowRate[hovered]!),
        at: pointer,
        alpha: shown,
      };
    }
  };
};

/** The hovered ribbon's name, in CSS px over the map (a screen layer). */
export const pulseFlowLabel: LayerFactory = () => {
  const at: Vec = { x: 0, y: 0 };
  return (ctx, _world, { camera, pulse }, theme) => {
    const label = pulse.label;
    if (!label) return;
    camera.worldToScreen(label.at, at);
    ctx.font = `600 ${TEXT_PX}px ${FONT}`;
    const w = ctx.measureText(label.text).width + PAD * 2;
    const h = TEXT_PX + PAD * 2;
    const x = Math.max(0, Math.min(at.x + OFFSET, camera.w - w));
    const y = Math.max(0, at.y - OFFSET - h);
    ctx.globalAlpha = label.alpha;
    ctx.fillStyle = css(theme.land, PLATE_ALPHA);
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = css(theme['text-1']);
    ctx.textBaseline = 'middle';
    ctx.fillText(label.text, x + PAD, y + h / 2 + 1);
  };
};
