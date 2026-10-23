import { describe, expect, test } from 'vitest';
import { TRANSFER_PENALTY } from '@/content/balance';
import { applyCommand } from './commands';
import { SYMBOLS } from './city';
import { int, pick, seedStreams } from './rng';
import { bestAt, costOf, isOptimal, routingFor, stateOf } from './routing';
import { makeWorld } from './testing';
import type { Id, Line, Symbol, World } from './types';

/** Stations 1..n with these symbols, and lines (lists of station ids) put straight in: routing reads only stops. */
function net(symbols: Symbol[], lines: [Id[], boolean?][]): World {
  const w = makeWorld({ stations: symbols.map((s, i) => [s, 50 + i * 60, 100 + (i % 3) * 60]) });
  lines.forEach(([stops, loop = false], slot) =>
    w.lines.push({ id: w.nextId++, slot, stops, loop, crossings: 0 }),
  );
  w.netVersion++;
  return w;
}

describe('hand-checked costs', () => {
  // a: 1 res – 2 off – 3 res      b: 3 res – 4 ret – 5 res      6 ret is on no line
  const w = net(['res', 'off', 'res', 'ret', 'res', 'ret'], [[[1, 2, 3]], [[3, 4, 5]]]);
  const [a, b] = w.lines.map((l) => l.id) as [Id, Id];

  test('two lines with a transfer', () => {
    expect(costOf(w, 1, a, 1, 'ret')).toBe(2 + TRANSFER_PENALTY + 1);
    expect(costOf(w, 1, a, -1, 'ret')).toBe(2 + TRANSFER_PENALTY + 1); // turns at the terminus for free
    expect(costOf(w, 2, a, -1, 'ret')).toBe(1 + 2 + TRANSFER_PENALTY + 1); // the long way: out to 1 and back
    expect(costOf(w, 3, a, 1, 'ret')).toBe(TRANSFER_PENALTY + 1); // a's terminus: change to b
    expect(costOf(w, 3, b, 1, 'ret')).toBe(1);
    expect(costOf(w, 3, b, -1, 'ret')).toBe(1);
    expect(costOf(w, 5, b, -1, 'off')).toBe(2 + TRANSFER_PENALTY + 1);
    expect(bestAt(w, 1, 'ret')).toBe(6);
    expect(bestAt(w, 3, 'ret')).toBe(1);
  });

  test('own symbol is 0; unknown, unserved and unreachable are Infinity', () => {
    expect(costOf(w, 4, b, 1, 'ret')).toBe(0);
    expect(bestAt(w, 4, 'ret')).toBe(0);
    expect(bestAt(w, 6, 'ret')).toBe(0); // even on no line
    expect(bestAt(w, 6, 'res')).toBe(Infinity);
    expect(costOf(w, 1, b, 1, 'ret')).toBe(Infinity); // b does not serve 1
    expect(costOf(w, 99, a, 1, 'ret')).toBe(Infinity);
    expect(costOf(w, 1, 99, 1, 'ret')).toBe(Infinity);
    expect(bestAt(w, 99, 'ret')).toBe(Infinity);
    expect(bestAt(w, 1, 'air')).toBe(Infinity); // no airport on the map
  });

  test('the board rule takes every cheapest train and nothing else', () => {
    expect(isOptimal(w, 3, b, 1, 'ret')).toBe(true);
    expect(isOptimal(w, 3, b, -1, 'ret')).toBe(true); // ties both board
    expect(isOptimal(w, 3, a, 1, 'ret')).toBe(false);
    expect(isOptimal(w, 2, a, 1, 'ret')).toBe(true);
    expect(isOptimal(w, 2, a, -1, 'ret')).toBe(false);
    expect(isOptimal(w, 1, a, 1, 'air')).toBe(false); // no route: nobody boards
  });
});

test('a loop runs both ways and through its closing pair', () => {
  const w = net(['res', 'off', 'off', 'ret'], [[[1, 2, 3, 4], true]]);
  const l = w.lines[0]!.id;
  expect(costOf(w, 1, l, -1, 'ret')).toBe(1); // 1 → 4 across the closing pair
  expect(costOf(w, 1, l, 1, 'ret')).toBe(3);
  expect(costOf(w, 4, l, 1, 'res')).toBe(1);
  expect(costOf(w, 4, l, -1, 'res')).toBe(3);
  expect(isOptimal(w, 2, l, 1, 'ret') && isOptimal(w, 2, l, -1, 'ret')).toBe(true); // 2 either way
  expect(isOptimal(w, 1, l, 1, 'ret')).toBe(false);
});

test('a loop goes only the ways its trains run, and the table follows them without an edit (D-80)', () => {
  const w = net(['res', 'off', 'off', 'ret'], [[[1, 2, 3, 4], true]]);
  const l = w.lines[0]!.id;
  const train = { line: l, dir: 1 } as World['trains'][number]; // routing reads only line and dir
  w.trains.push(train);
  expect(bestAt(w, 1, 'ret')).toBe(3); // only +1 runs: 1 → 2 → 3 → 4, not 1 → 4 against the train
  expect(costOf(w, 1, l, -1, 'ret')).toBe(Infinity);
  train.dir = -1; // no edit, so netVersion is unchanged
  expect(bestAt(w, 1, 'ret')).toBe(1);
  w.trains.length = 0; // no trains: both ways stay, as on an open line
  expect(costOf(w, 1, l, 1, 'ret')).toBe(3);
});

test('the table follows the network: cached until netVersion moves, rebuilt after an edit', () => {
  const w = makeWorld({
    stations: [
      ['res', 100, 100],
      ['off', 300, 100],
      ['ret', 300, 300],
    ],
    lines: [[0, 1]],
  });
  const line = w.lines[0]!.id;
  const table = routingFor(w);
  expect(routingFor(w)).toBe(table);
  expect(bestAt(w, 1, 'ret')).toBe(Infinity);
  applyCommand(w, { t: 'line.extend', line, end: 'tail', stop: 3 }, []);
  expect(routingFor(w)).not.toBe(table);
  expect(bestAt(w, 1, 'ret')).toBe(2);
});

/** Reference model, written from tech spec §7.5 alone: explicit states and edges, Bellman–Ford to a fixed point. */
function bruteForce(w: World): Map<string, number> {
  const key = (s: Id, l: Id, d: number) => `${s}/${l}/${d}`;
  const edges: [string, string, number][] = [];
  const at = new Map<Id, Line[]>();
  for (const line of w.lines) {
    const n = line.stops.length;
    for (let j = 0; j < n - (line.loop ? 0 : 1); j++) {
      const [s, t] = [line.stops[j]!, line.stops[(j + 1) % n]!];
      edges.push([key(s, line.id, 1), key(t, line.id, 1), 1], [key(t, line.id, -1), key(s, line.id, -1), 1]);
    }
    if (!line.loop) {
      edges.push([key(line.stops[n - 1]!, line.id, 1), key(line.stops[n - 1]!, line.id, -1), 0]);
      edges.push([key(line.stops[0]!, line.id, -1), key(line.stops[0]!, line.id, 1), 0]);
    }
    for (const s of line.stops) at.set(s, [...(at.get(s) ?? []), line]);
  }
  for (const [s, lines] of at)
    for (const l of lines)
      for (const m of lines)
        if (l !== m)
          for (const d of [1, -1])
            for (const e of [1, -1]) edges.push([key(s, l.id, d), key(s, m.id, e), TRANSFER_PENALTY]);
  const out = new Map<string, number>();
  for (const sym of SYMBOLS) {
    const c = new Map<string, number>();
    for (const [s, lines] of at)
      for (const l of lines)
        for (const d of [1, -1])
          c.set(key(s, l.id, d), w.stations.find((x) => x.id === s)!.symbol === sym ? 0 : Infinity);
    for (let changed = true; changed;) {
      changed = false;
      for (const [from, to, cost] of edges)
        if (c.get(to)! + cost < c.get(from)!) {
          c.set(from, c.get(to)! + cost);
          changed = true;
        }
    }
    for (const [k, v] of c) out.set(`${k}/${sym}`, v);
  }
  return out;
}

function randomNet(r: ReturnType<typeof seedStreams>['map'], stations: number, lines: number): World {
  const symbols = Array.from({ length: stations }, () => pick(r, SYMBOLS.slice(0, int(r, 2, 9))));
  const ids = symbols.map((_, i) => i + 1);
  return net(
    symbols,
    Array.from({ length: lines }, () => {
      const stops = [...ids];
      for (let i = stops.length - 1; i > 0; i--) {
        const j = int(r, 0, i); // Fisher–Yates, from the test's own stream
        [stops[i], stops[j]] = [stops[j]!, stops[i]!];
      }
      const n = int(r, 2, Math.min(stations, 7));
      return [stops.slice(0, n), n >= 3 && int(r, 0, 3) === 0];
    }),
  );
}

test('costs match a brute-force search on 200 random small networks', () => {
  const r = seedStreams(31).map;
  for (let n = 0; n < 200; n++) {
    const w = randomNet(r, int(r, 2, 8), int(r, 1, 3));
    const ref = bruteForce(w);
    for (const line of w.lines)
      for (const s of line.stops)
        for (const d of [1, -1] as const)
          for (const sym of SYMBOLS)
            expect(costOf(w, s, line.id, d, sym)).toBe(ref.get(`${s}/${line.id}/${d}/${sym}`));
    for (const st of w.stations)
      for (const sym of SYMBOLS) {
        const own = st.symbol === sym ? 0 : Infinity;
        const states = w.lines.flatMap((l) =>
          l.stops.includes(st.id) ? [1, -1].map((d) => ref.get(`${st.id}/${l.id}/${d}/${sym}`)!) : [],
        );
        expect(bestAt(w, st.id, sym)).toBe(Math.min(own, ...states));
      }
  }
});

// Following the cheapest move from any state always gets strictly closer: each finite cost is exactly one stop
// ridden plus the next state's, or a change of line plus that line's, so riders can never go round in circles.
test('property: every finite cost drops by at least 1 along the optimal next move', () => {
  const r = seedStreams(8).map;
  for (let n = 0; n < 50; n++) {
    const w = randomNet(r, 15, int(r, 2, 5));
    const t = routingFor(w);
    const states = t.next.length;
    for (let k = 0; k < SYMBOLS.length; k++)
      for (let s = 0; s < states; s++) {
        const c = t.cost[k * states + s]!;
        if (t.next[s]! < 0 || c === 0 || c === Infinity) continue;
        const ride = t.cost[k * states + t.next[s]!]!;
        let change = Infinity;
        const first = s - (s % t.perStation);
        for (let p = first; p < first + t.perStation; p++)
          if (t.next[p]! >= 0 && p >> 1 !== s >> 1) change = Math.min(change, t.cost[k * states + p]!);
        expect(c).toBe(Math.min(ride + 1, change + TRANSFER_PENALTY));
        expect(Math.min(ride, change)).toBeLessThanOrEqual(c - 1);
      }
    expect(stateOf(t, 999, w.lines[0]!.id, 1)).toBe(-1);
  }
});
