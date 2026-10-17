import { describe, expect, test } from 'vitest';
import { applyCommand } from './commands';
import { graphFor, isConnected, stationsOn, transferStations } from './network';
import { makeWorld } from './testing';

// Stations 1–6 west of the fixture river (no crossings needed); the first line is id 7.
const six = [
  ['res', 100, 100],
  ['off', 200, 100],
  ['ret', 300, 100],
  ['res', 100, 300],
  ['off', 200, 300],
  ['ret', 300, 300],
] as const;
const world = (lines: number[][]) => makeWorld({ stations: six.map((s) => [...s]), lines });
const edges = (w: ReturnType<typeof world>, id: number) =>
  graphFor(w).adj[graphFor(w).index.get(id)!]!.map((e) => [w.stations[e.to]!.id, e.line, e.dir]);

describe('adjacency', () => {
  test('both directions, with dir +1 along the stops', () => {
    const w = world([[0, 1, 2]]);
    expect(edges(w, 1)).toEqual([[2, 7, 1]]);
    expect(edges(w, 2)).toEqual([
      [1, 7, -1],
      [3, 7, 1],
    ]);
    expect(edges(w, 3)).toEqual([[2, 7, -1]]);
  });

  test('a loop adds the closing segment', () => {
    const w = world([[0, 1, 2]]);
    applyCommand(w, { t: 'line.extend', line: 7, end: 'tail', stop: 1 }, []);
    expect(edges(w, 1)).toEqual([
      [2, 7, 1],
      [3, 7, -1],
    ]);
    expect(edges(w, 3)).toEqual([
      [2, 7, -1],
      [1, 7, 1],
    ]);
  });

  test('unserved stations have no adjacency and no lines', () => {
    const g = graphFor(world([[0, 1]]));
    expect(g.adj[5]).toEqual([]);
    expect(g.linesAt[5]).toEqual([]);
  });
});

describe('connectivity', () => {
  test('two lines sharing a station form one component; removing the shared stop splits them', () => {
    const w = world([
      [0, 1, 2],
      [3, 4, 1],
    ]);
    const [a, b] = w.lines.map((l) => l.id); // each new line also gets a train, so ids are not consecutive
    expect(isConnected(w, 1, 4)).toBe(true);
    expect(transferStations(w)).toEqual([2]);
    expect(graphFor(w).linesAt[1]).toEqual([a, b]);

    applyCommand(w, { t: 'line.removeStop', line: b!, stop: 2 }, []);
    expect(isConnected(w, 1, 4)).toBe(false);
    expect(isConnected(w, 4, 5)).toBe(true);
    expect(transferStations(w)).toEqual([]);
  });

  test('an unserved station connects only to itself; unknown ids to nothing', () => {
    const w = world([[0, 1]]);
    expect(isConnected(w, 6, 6)).toBe(true);
    expect(isConnected(w, 6, 5)).toBe(false);
    expect(isConnected(w, 1, 99)).toBe(false);
  });

  test('stationsOn lists a line in order, and nothing for an unknown line', () => {
    const w = world([[2, 0, 1]]);
    expect(stationsOn(w, 7)).toEqual([3, 1, 2]);
    expect(stationsOn(w, 99)).toEqual([]);
  });
});

test('the cache is reused until netVersion changes, and never shared between world copies', () => {
  const w = world([[0, 1]]);
  const g = graphFor(w);
  expect(graphFor(w)).toBe(g);
  w.netVersion++;
  const g2 = graphFor(w);
  expect(g2).not.toBe(g);
  expect(g2).toEqual(g);
  const copy = structuredClone(w);
  expect(graphFor(copy)).not.toBe(g2);
});
