import { describe, expect, test } from 'vitest';
import { NEW_TRAIN_DWELL } from '@/content/balance';
import { applyCommand } from './commands';
import { distPointSegment } from './geometry';
import { inventoryInvariant } from './inventory';
import { legsFor } from './line-geometry';
import { float, int, seedStreams } from './rng';
import { fixtureCity, makeWorld } from './testing';
import { trainCapacity } from './boarding';
import { trainPos } from './trains';
import type { SimEvent, Train, World } from './types';

// Five stations in a row west of the river (ids 1–5), plus one off to the side (id 6).
const stations: ['res', number, number][] = [
  ['res', 100, 100],
  ['res', 200, 100],
  ['res', 300, 100],
  ['res', 400, 100],
  ['res', 500, 100],
  ['res', 120, 400],
];
const withLocos = (locos: number, lines: number[][] = []) =>
  makeWorld({
    city: { ...fixtureCity(), start: { lines: 3, locos, cars: 0, crossings: 2, interchanges: 0 } },
    stations,
    lines,
  });
const add = (w: World, line: number, near: number) => {
  const ev: SimEvent[] = [];
  applyCommand(w, { t: 'train.add', line, near }, ev);
  return ev;
};
const last = (w: World) => w.trains.at(-1)!;

describe('line.create adds a train when a locomotive is free', () => {
  test('at the first stop, heading along the line, after a short dwell', () => {
    const w = withLocos(1, [[0, 1, 2]]);
    expect(w.trains).toHaveLength(1);
    expect(w.inv.locos).toBe(0);
    expect(last(w)).toMatchObject({
      line: 7,
      dist: 0,
      dir: 1,
      speed: 0,
      dwell: NEW_TRAIN_DWELL,
      cars: 0,
    });
    expect(last(w).prev).toEqual({ x: 100, y: 100 });
    expect(trainPos(w, last(w))).toEqual({ x: 100, y: 100 });
  });

  test('even when the geometry cache is warm, as it is while the renderer runs', () => {
    const w = withLocos(2, [[0, 1]]);
    legsFor(w, 7); // cache filled for the current netVersion
    applyCommand(w, { t: 'line.create', stops: [3, 4] }, []);
    expect(last(w).prev).toEqual({ x: 300, y: 100 });
  });

  test('and not when none is free', () => {
    const w = withLocos(0, [[0, 1, 2]]);
    expect(w.lines).toHaveLength(1);
    expect(w.trains).toEqual([]);
  });
});

describe('train.add', () => {
  test('places at the stop nearest to `near`, facing the side with more stops', () => {
    const w = withLocos(3, [[0, 1, 2, 3, 4]]);
    add(w, 7, 4); // stop index 3: one stop ahead, three behind
    expect(last(w)).toMatchObject({ dist: 300, dir: -1 }); // stops are 100 apart
    expect(trainPos(w, last(w))).toEqual({ x: 400, y: 100 });
    add(w, 7, 6); // station 6 is off the line; stop 1 (100,100) is nearest
    expect(last(w)).toMatchObject({ dist: 0, dir: 1 });
    expect(w.inv.locos).toBe(0);
    expect(inventoryInvariant(w)).toEqual([]);
  });

  test('a middle stop with equal sides heads along the line', () => {
    const w = withLocos(2, [[0, 1, 2]]);
    add(w, 7, 2);
    expect(last(w)).toMatchObject({ dist: 100, dir: 1 });
  });

  test('without a locomotive it is rejected and nothing changes', () => {
    const w = withLocos(1, [[0, 1]]);
    const before = JSON.stringify(w);
    expect(add(w, 7, 1)).toEqual([{ tick: 0, e: 'rejected', cmd: 'train.add', reason: 'noLoco' }]);
    expect(JSON.stringify(w)).toBe(before);
  });

  test('an unknown line is rejected', () => {
    const w = withLocos(2, [[0, 1]]);
    expect(add(w, 99, 1)).toEqual([{ tick: 0, e: 'rejected', cmd: 'train.add', reason: 'unknownId' }]);
  });
});

test('capacity is 6 per locomotive and carriage', () => {
  expect(trainCapacity({ cars: 0 } as Train)).toBe(6);
  expect(trainCapacity({ cars: 2 } as Train)).toBe(18);
});

// TRAIN-001 acceptance: trainPos is always on the line's drawn geometry.
test('property: trainPos lies on the drawn geometry for 5 000 random train states', () => {
  const r = seedStreams(31).map;
  for (let n = 0; n < 100; n++) {
    const w = makeWorld({
      city: { ...fixtureCity(), start: { lines: 3, locos: 3, cars: 0, crossings: 9, interchanges: 0 } },
      stations: Array.from(
        { length: 6 },
        (_, i) => ['res', 60 + i * 80 + int(r, 0, 40), int(r, 40, 560)] as ['res', number, number],
      ),
      lines: [
        [0, 1, 2, 3],
        [3, 4, 5, 1],
      ],
    });
    if (n % 2) applyCommand(w, { t: 'line.extend', line: w.lines[0]!.id, end: 'tail', stop: 1 }, []); // a loop
    for (const line of w.lines) {
      const g = legsFor(w, line.id)!;
      const total = g.cum[g.cum.length - 1]!;
      for (let k = 0; k < 25; k++) {
        const t = { ...w.trains[0]!, line: line.id };
        t.dir = int(r, 0, 1) ? 1 : -1;
        t.dist = float(r) * total * 1.5; // overshoot included: positions clamp to the line
        const p = trainPos(w, t);
        let best = Infinity;
        for (let i = 2; i < g.pts.length; i += 2)
          best = Math.min(
            best,
            distPointSegment(p, { x: g.pts[i - 2]!, y: g.pts[i - 1]! }, { x: g.pts[i]!, y: g.pts[i + 1]! }),
          );
        expect(best).toBeLessThan(1e-6);
      }
    }
  }
});

test('dist runs along the whole line from stop 0; on a loop, `total` is stop 0 again', () => {
  const w = withLocos(1, [[0, 1, 5]]);
  applyCommand(w, { t: 'line.extend', line: 7, end: 'tail', stop: 1 }, []); // loop 1 → 2 → 6 → 1
  const g = legsFor(w, 7)!;
  const at = (dist: number) => trainPos(w, { ...last(w), dist });
  expect(at(0)).toEqual({ x: 100, y: 100 });
  expect(at(50)).toEqual({ x: 150, y: 100 }); // part-way along a leg
  expect(at(g.stopAt[1]!)).toEqual({ x: 200, y: 100 });
  expect(at(g.stopAt[2]!)).toEqual({ x: 120, y: 400 });
  expect(at(g.cum[g.cum.length - 1]!)).toEqual({ x: 100, y: 100 });
});

test('a train whose line is gone stays where it was last seen', () => {
  const w = withLocos(1, [[0, 1, 2]]);
  const t = last(w);
  applyCommand(w, { t: 'line.delete', line: 7 }, []);
  expect(trainPos(w, t)).toEqual({ x: 100, y: 100 });
});
