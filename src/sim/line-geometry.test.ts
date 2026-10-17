import { describe, expect, test } from 'vitest';
import { CORRIDOR_OFFSET } from '@/content/balance';
import { applyCommand } from './commands';
import { legsFor, octilinearPath } from './line-geometry';
import { int, seedStreams } from './rng';
import { makeWorld } from './testing';
import type { Vec } from './types';

const v = (x: number, y: number): Vec => ({ x, y });
const E = v(1, 0);
const NE = v(Math.SQRT1_2, Math.SQRT1_2);
const points = (pts: Float64Array) =>
  Array.from({ length: pts.length / 2 }, (_, i) => [pts[2 * i], pts[2 * i + 1]]);

describe('octilinearPath', () => {
  test.each<[string, Vec, Vec[]]>([
    ['horizontal', v(100, 0), [v(0, 0), v(100, 0)]],
    ['vertical', v(0, -80), [v(0, 0), v(0, -80)]],
    ['diagonal', v(-50, 50), [v(0, 0), v(-50, 50)]],
  ])('%s needs no bend', (_name, b, want) => {
    expect(octilinearPath(v(0, 0), b, E)).toEqual(want);
  });

  test('a generic segment bends once: diagonal first unless the line arrives heading straight', () => {
    const b = v(100, 40);
    expect(octilinearPath(v(0, 0), b, null)).toEqual([v(0, 0), v(40, 40), b]); // first segment: diagonal first
    expect(octilinearPath(v(0, 0), b, NE)).toEqual([v(0, 0), v(40, 40), b]); // keeps heading NE
    expect(octilinearPath(v(0, 0), b, E)).toEqual([v(0, 0), v(60, 0), b]); // keeps heading E
  });

  test('every leg of 2 000 random paths is horizontal, vertical or at 45°', () => {
    const r = seedStreams(8).map;
    const dirs = [null, E, NE, v(0, 1), v(-Math.SQRT1_2, Math.SQRT1_2)];
    for (let i = 0; i < 2000; i++) {
      const path = octilinearPath(
        v(int(r, -500, 500), int(r, -500, 500)),
        v(int(r, -500, 500), int(r, -500, 500)),
        dirs[i % 5]!,
      );
      for (let k = 1; k < path.length; k++) {
        const dx = Math.abs(path[k]!.x - path[k - 1]!.x);
        const dy = Math.abs(path[k]!.y - path[k - 1]!.y);
        expect(dx === 0 || dy === 0 || Math.abs(dx - dy) < 1e-9).toBe(true);
      }
    }
  });
});

describe('legsFor', () => {
  test('an unshared line runs through its stations, with cum rising and stopAt at each stop', () => {
    const w = makeWorld({
      stations: [
        ['res', 0, 0],
        ['off', 100, 40],
        ['ret', 100, 200],
      ],
      lines: [[0, 1, 2]],
    });
    const g = legsFor(w, 4)!;
    expect(points(g.pts)).toEqual([
      [0, 0],
      [40, 40],
      [100, 40],
      [100, 200],
    ]);
    expect(g.stopAt).toEqual([0, g.cum[2], g.cum[3]]);
    for (let i = 1; i < g.cum.length; i++) expect(g.cum[i]!).toBeGreaterThan(g.cum[i - 1]!);
  });

  test('a loop closes back on its first stop, with one stopAt per stop', () => {
    const w = makeWorld({
      stations: [
        ['res', 0, 0],
        ['off', 100, 0],
        ['ret', 100, 100],
      ],
      lines: [[0, 1, 2]],
    });
    applyCommand(w, { t: 'line.extend', line: 4, end: 'tail', stop: 1 }, []);
    const g = legsFor(w, 4)!;
    expect(points(g.pts).at(-1)).toEqual([0, 0]);
    expect(g.stopAt).toHaveLength(3);
    expect(g.cum.at(-1)).toBeCloseTo(100 + 100 + Math.SQRT2 * 100);
  });

  test.each([2, 3])('%i lines sharing a station pair sit symmetrically, ordered by slot', (k) => {
    const w = makeWorld({
      stations: [
        ['res', 0, 0],
        ['off', 300, 0],
      ],
      lines: Array.from({ length: k }, () => [0, 1]),
    });
    const ys = w.lines.map((l) => legsFor(w, l.id)!.pts[1]);
    const want = Array.from({ length: k }, (_, i) => (i - (k - 1) / 2) * CORRIDOR_OFFSET);
    expect(ys.map((y) => y! + 0)).toEqual(want.map((y) => y + 0)); // + 0 folds -0 into 0
  });

  test('lines running the shared pair in opposite directions still agree on sides', () => {
    const w = makeWorld({
      stations: [
        ['res', 0, 0],
        ['off', 300, 0],
      ],
      lines: [
        [0, 1],
        [1, 0],
      ],
    });
    const [a, b] = w.lines.map((l) => legsFor(w, l.id)!.pts[1]);
    expect(Math.abs(a! - b!)).toBe(CORRIDOR_OFFSET);
  });

  test('the cache is reused until netVersion changes, and never shared between world copies', () => {
    const w = makeWorld({
      stations: [
        ['res', 0, 0],
        ['off', 300, 0],
        ['ret', 300, 300],
      ],
      lines: [[0, 1]],
    });
    const first = legsFor(w, 4);
    expect(legsFor(w, 4)).toBe(first);
    applyCommand(w, { t: 'line.extend', line: 4, end: 'tail', stop: 3 }, []);
    const second = legsFor(w, 4);
    expect(second).not.toBe(first);
    expect(second!.stopAt).toHaveLength(3);
    const copy = structuredClone(w);
    expect(legsFor(copy, 4)).not.toBe(second);
    expect(legsFor(copy, 4)).toEqual(second);
    expect(legsFor(w, 99)).toBeUndefined();
  });
});
