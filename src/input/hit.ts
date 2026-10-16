// Hit testing (INPUT-002, tech spec §9): what is under a world point, with a radius of 22 CSS px (28 for touch)
// converted to world units at the current zoom. Kinds are tested in priority order (edge indicator → terminus tab →
// train → station → line leg); tabs, trains, stations and legs are built in, and the game screen adds the edge
// indicators' (`chevronHits`) with `addHitLayer`. Each kind returns its own reused object, so copy a hit to keep it.
// While something is dragged in from the dock, the drop tool (INPUT-005) tests only the kind it goes onto, with
// `hitStation`, `hitTrain` and `hitLeg`.
import { TAB_STEM, tabsFor } from '@/render/layers/lines';
import { CAR_PITCH } from '@/render/layers/trains';
import type { View } from '@/render/renderer';
import { legsFor } from '@/sim/line-geometry';
import { trainPos } from '@/sim/trains';
import type { Id, Vec, World } from '@/sim/types';

export type Hit =
  | { kind: 'station'; id: Id }
  | { kind: 'leg'; line: Id; leg: number; t: number }
  | { kind: 'tab'; line: Id; end: 'head' | 'tail' }
  | { kind: 'train'; id: Id }
  | { kind: 'chevron'; id: Id }
  | { kind: 'empty' };

/** Hit radius in CSS px, for fine pointers (mouse, pen) and for touch (tech spec §9). */
export const HIT_PX = 22;
export const HIT_PX_COARSE = 28;

/** Lower runs first. */
export const HIT_PRIORITY = { chevron: 0, tab: 10, train: 20, station: 30, leg: 40 } as const;

export interface HitLayer {
  priority: number;
  /** The hit within `r` world units of `p`, or null. */
  test(w: Readonly<World>, p: Vec, r: number): Hit | null;
}

const STATION: { kind: 'station'; id: Id } = { kind: 'station', id: 0 };
const EMPTY: Hit = { kind: 'empty' };

/** The nearest station within r. ponytail: O(n) scan; add a uniform grid past ~500 entities. */
export function hitStation(w: Readonly<World>, p: Vec, r: number): Hit | null {
  let best = r * r;
  let found = false;
  for (const s of w.stations) {
    const dx = s.pos.x - p.x;
    const dy = s.pos.y - p.y;
    const d2 = dx * dx + dy * dy;
    if (d2 <= best) {
      best = d2;
      STATION.id = s.id;
      found = true;
    }
  }
  return found ? STATION : null;
}

const TAB: { kind: 'tab'; line: Id; end: 'head' | 'tail' } = { kind: 'tab', line: 0, end: 'head' };
const ENDS = ['head', 'tail'] as const;

/**
 * The nearest terminus tab within r, measured to its crossbar (INPUT-004). Only the outer half of the stem counts,
 * so a press on the terminus station itself still starts a new line.
 */
function hitTab(w: Readonly<World>, p: Vec, r: number): Hit | null {
  let best = r * r;
  let found = false;
  for (const line of w.lines) {
    const tabs = tabsFor(w, line.id);
    if (!tabs) continue;
    for (let i = 0; i < tabs.length; i++) {
      const tab = tabs[i]!;
      const dx = p.x - tab.x;
      const dy = p.y - tab.y;
      const d2 = dx * dx + dy * dy;
      if (dx * tab.ux + dy * tab.uy >= -TAB_STEM / 2 && d2 <= best) {
        best = d2;
        TAB.line = line.id;
        TAB.end = ENDS[i]!;
        found = true;
      }
    }
  }
  return found ? TAB : null;
}

const LEG: { kind: 'leg'; line: Id; leg: number; t: number } = { kind: 'leg', line: 0, leg: 0, t: 0 };

/** The nearest line within r, on its drawn path: which leg (stop i to i + 1) and how far along it, 0–1. */
export function hitLeg(w: Readonly<World>, p: Vec, r: number): Hit | null {
  let best = r * r;
  let along = 0;
  let legs = 0;
  let stopAt: number[] | null = null;
  let total = 0;
  for (const line of w.lines) {
    const g = legsFor(w as World, line.id);
    if (!g) continue;
    const { pts, cum } = g;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i]!;
      const ay = pts[i + 1]!;
      const dx = pts[i + 2]! - ax;
      const dy = pts[i + 3]! - ay;
      const l2 = dx * dx + dy * dy;
      const k = l2 ? Math.min(1, Math.max(0, ((p.x - ax) * dx + (p.y - ay) * dy) / l2)) : 0;
      const ex = ax + dx * k - p.x;
      const ey = ay + dy * k - p.y;
      const d2 = ex * ex + ey * ey;
      if (d2 > best) continue;
      best = d2;
      LEG.line = line.id;
      along = cum[i / 2]! + k * (cum[i / 2 + 1]! - cum[i / 2]!);
      legs = line.stops.length - (line.loop ? 0 : 1);
      stopAt = g.stopAt;
      total = cum[cum.length - 1]!;
    }
  }
  if (!stopAt) return null;
  let j = 0;
  while (j + 1 < legs && stopAt[j + 1]! <= along) j++;
  const end = j + 1 < stopAt.length ? stopAt[j + 1]! : total;
  LEG.leg = j;
  LEG.t = end > stopAt[j]! ? (along - stopAt[j]!) / (end - stopAt[j]!) : 0;
  return LEG;
}

const TRAIN: { kind: 'train'; id: Id; d: number } = { kind: 'train', id: 0, d: 0 };

/**
 * The nearest train within r of its middle, reaching half a carriage further for each carriage it pulls. `d` is how
 * far it is. ponytail: a circle, not the cars' outline; test each car if long trains on bends get missed.
 */
export function hitTrain(w: Readonly<World>, p: Vec, r: number): typeof TRAIN | null {
  let best = Infinity;
  let id: Id | null = null;
  for (const t of w.trains) {
    const at = trainPos(w as World, t);
    const reach = r + (t.cars * CAR_PITCH) / 2;
    const d2 = (at.x - p.x) ** 2 + (at.y - p.y) ** 2;
    if (d2 <= reach * reach && d2 < best) [best, id] = [d2, t.id];
  }
  if (id === null) return null;
  TRAIN.id = id;
  TRAIN.d = Math.sqrt(best);
  return TRAIN;
}

const layers: HitLayer[] = [
  { priority: HIT_PRIORITY.tab, test: hitTab },
  {
    // A station at least as near wins, so a train standing at a stop never covers it: lines still start there.
    priority: HIT_PRIORITY.train,
    test: (w, p, r) => {
      const t = hitTrain(w, p, r);
      return t && !hitStation(w, p, Math.min(r, t.d)) ? t : null;
    },
  },
  { priority: HIT_PRIORITY.station, test: hitStation },
  { priority: HIT_PRIORITY.leg, test: hitLeg },
];

const CHEVRON: { kind: 'chevron'; id: Id } = { kind: 'chevron', id: 0 };
const onScreen = { x: 0, y: 0 };

/**
 * The edge indicators the renderer drew last frame (CANVAS-009), as a hit layer for `addHitLayer`. They live in
 * screen space, so the point goes back to CSS px; a plate is hit within the pointer radius or its own, whichever is
 * larger, and of two at the same spot the one drawn on top (the more urgent). `id` is the station it points at.
 */
export function chevronHits(view: View): HitLayer {
  return {
    priority: HIT_PRIORITY.chevron,
    test(_w, p, r) {
      const { camera, chevrons } = view;
      camera.worldToScreen(p, onScreen);
      let best = Infinity;
      for (const c of chevrons) {
        const d2 = (c.x - onScreen.x) ** 2 + (c.y - onScreen.y) ** 2;
        const reach = Math.max(r * camera.zoom, c.r);
        if (d2 <= reach * reach && d2 <= best) {
          // on a tie the later wins: it is drawn on top
          best = d2;
          CHEVRON.id = c.station;
        }
      }
      return best < Infinity ? CHEVRON : null;
    },
  };
}

/** Adds a layer in priority order; returns a function that removes it. */
export function addHitLayer(layer: HitLayer): () => void {
  layers.push(layer);
  layers.sort((a, b) => a.priority - b.priority);
  return () => {
    const i = layers.indexOf(layer);
    if (i >= 0) layers.splice(i, 1);
  };
}

/** What is under `p` (world units) at `zoom` (CSS px per world unit). The result object is reused. */
export function hitTest(w: Readonly<World>, p: Vec, zoom: number, coarse: boolean): Hit {
  const r = (coarse ? HIT_PX_COARSE : HIT_PX) / zoom;
  for (const layer of layers) {
    const h = layer.test(w, p, r);
    if (h) return h;
  }
  return EMPTY;
}
