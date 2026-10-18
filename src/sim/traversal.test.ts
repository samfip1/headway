import { describe, expect, test } from 'vitest';
import { TICK_HZ, TRAIN_CRUISE_SPEED } from '@/content/balance';
import { applyCommand } from './commands';
import { distPointSegment } from './geometry';
import { legsFor } from './line-geometry';
import { int, seedStreams } from './rng';
import { step } from './step';
import { makeWorld } from './testing';
import { trainPos } from './trains';
import type { SimEvent, Train, World } from './types';

const MINUTE = 60 * TICK_HZ;
const rules = { upgrades: 'none' as const }; // no weekly pause
type Spec = Parameters<typeof makeWorld>[0];
const row = (...xs: number[]) => xs.map((x): ['res', number, number] => ['res', x, 100]);
const square = (): ['res', number, number][] => [
  ['res', 100, 100],
  ['res', 300, 100],
  ['res', 300, 300],
  ['res', 100, 300],
];

/** The stop indices train `t` visits: where it starts, then every arrival, over `ticks` ticks. */
function visits(w: World, t: Train, ticks: number): number[] {
  const line = w.lines.find((l) => l.id === t.line)!;
  const seq = [legsFor(w, line.id)!.stopAt.indexOf(t.dist)];
  const ev: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) step(w, [], ev);
  for (const e of ev) if (e.e === 'trainArrived' && e.train === t.id) seq.push(line.stops.indexOf(e.station));
  return seq;
}

/** What the visits must be: shuttle between the ends of an open line, or circulate on a loop. */
function model(n: number, loop: boolean, start: number, dir: 1 | -1, length: number): number[] {
  const out = [start];
  for (let k = start, d = dir; out.length < length; out.push(k)) {
    if (loop) k = (k + d + n) % n;
    else {
      if (k + d < 0 || k + d >= n) d = d === 1 ? -1 : 1;
      k += d;
    }
  }
  return out;
}

describe('stop sequences (10 minutes, and 4× the ticks)', () => {
  const first = (w: World) => w.trains[0]!;
  const midLine = (w: World) => (
    applyCommand(w, { t: 'train.add', line: w.lines[0]!.id, near: 4 }, []),
    w.trains[1]!
  );
  const backwards = (w: World) => Object.assign(w.trains[0]!, { dir: -1 as const });
  test.each<[string, Spec, boolean, (w: World) => Train, 1 | -1, number[]]>([
    [
      'a shuttle on 3 stops',
      { stations: row(100, 300, 500), lines: [[0, 1, 2]] },
      false,
      first,
      1,
      [0, 1, 2, 1, 0],
    ],
    [
      'stops 3 units apart',
      { stations: row(100, 103, 106, 109), lines: [[0, 1, 2, 3]] },
      false,
      first,
      1,
      [0, 1, 2, 3, 2],
    ],
    [
      'a train starting mid-line, heading back',
      { stations: row(100, 200, 300, 400, 500), lines: [[0, 1, 2, 3, 4]] },
      false,
      midLine,
      -1,
      [3, 2, 1, 0, 1, 2, 3, 4, 3],
    ],
    ['a loop', { stations: square(), lines: [[0, 1, 2, 3]] }, true, first, 1, [0, 1, 2, 3, 0, 1]],
    [
      'a loop, run backwards',
      { stations: square(), lines: [[0, 1, 2, 3]] },
      true,
      backwards,
      -1,
      [0, 3, 2, 1, 0, 3],
    ],
  ])('%s', (_name, spec, loop, train, dir, opening) => {
    for (const minutes of [10, 40]) {
      const w = makeWorld({ ...spec, rules });
      if (loop) applyCommand(w, { t: 'line.extend', line: w.lines[0]!.id, end: 'tail', stop: 1 }, []);
      const t = train(w);
      const seq = visits(w, t, minutes * MINUTE);
      expect(seq.slice(0, opening.length)).toEqual(opening);
      expect(seq).toEqual(model(w.lines[0]!.stops.length, loop, opening[0]!, dir, seq.length));
      expect(seq.length).toBeGreaterThan(minutes * 10);
    }
  });
});

// TRAIN-002: every tick, every train is on its line's drawn geometry, within the line, under cruise speed, and
// `prev` holds where it was before the tick.
test('property: 20 random networks × 2 000 ticks keep every train on its geometry', () => {
  const r = seedStreams(17).map;
  for (let n = 0; n < 20; n++) {
    const w = makeWorld({
      rules,
      city: { ...makeWorld().city, start: { lines: 3, locos: 6, cars: 0, crossings: 9, interchanges: 0 } },
      stations: Array.from(
        { length: 6 },
        (_, i) => ['res', 60 + i * 80 + int(r, 0, 40), int(r, 40, 560)] as ['res', number, number],
      ),
      lines: [
        [0, 1, 2, 3],
        [3, 4, 5, 1],
      ],
    });
    if (n % 2) applyCommand(w, { t: 'line.extend', line: w.lines[0]!.id, end: 'tail', stop: 1 }, []);
    for (const line of w.lines)
      applyCommand(
        w,
        { t: 'train.add', line: line.id, near: line.stops[int(r, 0, line.stops.length - 1)]! },
        [],
      );
    for (let tick = 0; tick < 2000; tick++) {
      const before = w.trains.map((t) => trainPos(w, t));
      step(w, [], []);
      w.trains.forEach((t, i) => {
        const g = legsFor(w, t.line!)!;
        const p = trainPos(w, t);
        let best = Infinity;
        for (let k = 2; k < g.pts.length; k += 2)
          best = Math.min(
            best,
            distPointSegment(p, { x: g.pts[k - 2]!, y: g.pts[k - 1]! }, { x: g.pts[k]!, y: g.pts[k + 1]! }),
          );
        expect(best).toBeLessThan(1e-6);
        expect(t.dist).toBeGreaterThanOrEqual(0);
        expect(t.dist).toBeLessThanOrEqual(g.cum[g.cum.length - 1]!);
        expect(t.speed).toBeLessThanOrEqual(TRAIN_CRUISE_SPEED);
        expect(t.prev).toEqual(before[i]);
      });
    }
  }
});
