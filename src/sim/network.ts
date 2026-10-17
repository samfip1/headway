// The network graph (NET-001): which stations connect, on which line, in which direction. Derived from the
// stations and lines and cached per world object until netVersion changes; spawning a station bumps it too (D-27).
import type { Id, World } from './types';

/** A ride to the next stop. `to` is a station index; `dir` is +1 along `line.stops`, −1 against it. */
export interface Edge {
  to: number;
  line: Id;
  dir: 1 | -1;
}

export interface Graph {
  index: ReadonlyMap<Id, number>; // station id → index into the arrays below (the order of w.stations)
  adj: Edge[][]; // an unserved station has none
  linesAt: Id[][];
  components: number[]; // equal ⇔ connected; an unserved station is alone in its own
  transfers: Id[]; // stations served by 2 or more lines (not the interchange upgrade)
}

const cache = new WeakMap<World, { version: number; graph: Graph }>();

/** The graph for the current network. A cache hit allocates nothing. */
export function graphFor(w: World): Graph {
  const hit = cache.get(w);
  if (hit && hit.version === w.netVersion) return hit.graph;
  const graph = build(w);
  cache.set(w, { version: w.netVersion, graph });
  return graph;
}

function build(w: World): Graph {
  const n = w.stations.length;
  const index = new Map(w.stations.map((s, i) => [s.id, i]));
  const adj: Edge[][] = Array.from({ length: n }, () => []);
  const linesAt: Id[][] = Array.from({ length: n }, () => []);
  const parent = Array.from({ length: n }, (_, i) => i); // union-find
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  for (const line of w.lines) {
    const at = line.stops.map((id) => index.get(id)!);
    for (const i of at) linesAt[i]!.push(line.id);
    for (let j = 0; j < at.length - (line.loop ? 0 : 1); j++) {
      const a = at[j]!;
      const b = at[(j + 1) % at.length]!;
      adj[a]!.push({ to: b, line: line.id, dir: 1 });
      adj[b]!.push({ to: a, line: line.id, dir: -1 });
      parent[find(a)] = find(b);
    }
  }
  return {
    index,
    adj,
    linesAt,
    components: parent.map((_, i) => find(i)),
    transfers: w.stations.filter((_, i) => linesAt[i]!.length >= 2).map((s) => s.id),
  };
}

/** Whether a passenger could ride from a to b, changing lines as needed. Unknown ids are never connected. */
export function isConnected(w: World, a: Id, b: Id): boolean {
  const g = graphFor(w);
  const i = g.index.get(a);
  const j = g.index.get(b);
  return i !== undefined && j !== undefined && g.components[i] === g.components[j];
}

export const transferStations = (w: World): readonly Id[] => graphFor(w).transfers;

export const stationsOn = (w: World, line: Id): readonly Id[] =>
  w.lines.find((l) => l.id === line)?.stops ?? [];
