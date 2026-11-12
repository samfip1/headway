// Where a Pulse flow goes (PULSE-004): the route its passengers take, walked through the routing table the way they
// ride it, and the ground that route covers on the map. Cached per routing table, so until the network changes.
import { TRANSFER_PENALTY } from '@/content/balance';
import { legsFor } from '@/sim/line-geometry';
import { type Routing, routingFor } from '@/sim/routing';
import type { World } from '@/sim/types';
import { NSYM } from './sampler';

/**
 * The states of a cheapest route from station index `i` to symbol index `k`, starting where a passenger there boards
 * and ending at cost 0; null with no route. Each step rides on or changes line, whichever the table says is cheaper.
 */
export function routeStates(r: Routing, i: number, k: number): number[] | null {
  const { next, cost, perStation } = r;
  const base = k * next.length;
  let s = -1;
  for (let p = i * perStation; p < (i + 1) * perStation; p++)
    if (next[p]! >= 0 && (s < 0 || cost[base + p]! < cost[base + s]!)) s = p;
  if (s < 0 || cost[base + s] === Infinity) return null;
  const out = [s];
  while (cost[base + s]! > 0 && out.length <= next.length) {
    let to = next[s]!;
    let best = 1 + cost[base + to]!;
    const first = s - (s % perStation);
    for (let p = first; p < first + perStation; p++)
      if (
        next[p]! >= 0 &&
        (p - first) >> 1 !== (s - first) >> 1 &&
        TRANSFER_PENALTY + cost[base + p]! < best
      ) {
        best = TRANSFER_PENALTY + cost[base + p]!;
        to = p;
      }
    s = to;
    out.push(s);
  }
  return out;
}

/** A polyline in world units, origin first: x0, y0, x1, y1, …, and the distance along it at each vertex. */
export interface FlowPath {
  pts: Float64Array;
  cum: Float64Array;
}

const cache = new WeakMap<Routing, Map<number, FlowPath | null>>();

/** The drawn route of flow `key` (origin station id × NSYM + symbol index), along each line's track; null with none. */
export function flowPath(w: World, key: number): FlowPath | null {
  const r = routingFor(w);
  let paths = cache.get(r);
  if (!paths) cache.set(r, (paths = new Map()));
  let path = paths.get(key);
  if (path === undefined) paths.set(key, (path = build(w, r, key)));
  return path;
}

function build(w: World, r: Routing, key: number): FlowPath | null {
  const i = r.stationIdx.get((key / NSYM) | 0);
  const states = i === undefined ? null : routeStates(r, i, key % NSYM);
  if (!states) return null;
  const xy: number[] = [];
  const add = (x: number, y: number) => {
    if (xy.length && xy[xy.length - 2] === x && xy[xy.length - 1] === y) return;
    xy.push(x, y);
  };
  for (let n = 0; n + 1 < states.length; n++) {
    const s = states[n]!;
    const t = states[n + 1]!;
    if (r.next[s] !== t) continue; // a change of line covers no ground
    const line = w.lines[(s % r.perStation) >> 1]!;
    const g = legsFor(w, line.id)!;
    const stops = line.stops.length;
    const a = line.stops.indexOf(w.stations[(s / r.perStation) | 0]!.id);
    const b = line.stops.indexOf(w.stations[(t / r.perStation) | 0]!.id);
    const forward = line.loop ? b === (a + 1) % stops : b === a + 1;
    const leg = forward ? a : b;
    const from = g.stopAt[leg]!;
    const to = leg + 1 < g.stopAt.length ? g.stopAt[leg + 1]! : g.cum[g.cum.length - 1]!;
    const vs: number[] = [];
    for (let v = 0; v < g.cum.length; v++) if (g.cum[v]! >= from && g.cum[v]! <= to) vs.push(v);
    if (!forward) vs.reverse();
    for (const v of vs) add(g.pts[v * 2]!, g.pts[v * 2 + 1]!);
  }
  if (xy.length < 4) return null;
  const cum = new Float64Array(xy.length / 2);
  for (let v = 1; v < cum.length; v++)
    cum[v] = cum[v - 1]! + Math.hypot(xy[v * 2]! - xy[v * 2 - 2]!, xy[v * 2 + 1]! - xy[v * 2 - 1]!);
  return { pts: Float64Array.from(xy), cum };
}
