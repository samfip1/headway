import { describe, expect, it } from 'vitest';
import { validateCity } from '@/sim/city';
import { polygonSelfIntersects } from '@/sim/geometry';
import type { Vec } from '@/sim/types';
import { canExtend, chaikin, offset, river } from './polygon';
import { blankDraft, open, reduce } from './state';

const v = (x: number, y: number): Vec => ({ x, y });
const bounds = { w: 1600, h: 1000 };

describe('polygon', () => {
  it('smooths a line by cutting its corners, and keeps its ends', () => {
    expect(chaikin([v(0, 0), v(100, 0), v(100, 100)], 1)).toEqual([
      v(0, 0),
      v(75, 0),
      v(100, 25),
      v(100, 100),
    ]);
    const twice = chaikin([v(0, 0), v(100, 0), v(100, 100)]);
    expect(twice).toHaveLength(6);
    expect(twice[0]).toEqual(v(0, 0));
    expect(twice.at(-1)).toEqual(v(100, 100));
    expect(chaikin([v(0, 0), v(10, 10)])).toEqual([v(0, 0), v(10, 10)]); // nothing to cut
  });

  it('widens a line into a band, out along one side and back along the other', () => {
    expect(offset([v(0, 0), v(100, 0), v(200, 0)], 40)).toEqual([
      v(0, 20),
      v(100, 20),
      v(200, 20),
      v(200, -20),
      v(100, -20),
      v(0, -20),
    ]);
  });

  it('takes no corner whose edge would cross the shape, or run back along the last edge', () => {
    const z = [v(0, 0), v(100, 0), v(100, 100)];
    expect(canExtend(z, v(0, 100))).toBe(true);
    expect(canExtend(z, v(50, -50))).toBe(false); // crosses the first edge
    expect(canExtend(z, v(100, 100))).toBe(false); // the same point again
    expect(canExtend(z, v(100, 50))).toBe(false); // back along the edge it came by
    expect(canExtend([], v(5, 5))).toBe(true);
  });

  it('brushes a river that runs off the map square, and refuses one that crosses itself', () => {
    const stroke = [v(400, -80), v(420, 200), v(500, 500), v(480, 800), v(520, 1100)];
    const r = river(stroke, 40, bounds)!;
    expect(r.ok).toBe(true);
    expect(polygonSelfIntersects(r.poly)).toBe(false);
    expect(r.poly.every((p) => p.x >= 0 && p.x <= 1600 && p.y >= 0 && p.y <= 1000)).toBe(true);
    expect(r.poly.filter((p) => p.y === 0)).toHaveLength(2); // both banks end on the edge
    expect(r.poly.filter((p) => p.y === 1000)).toHaveLength(2);
    expect(validateCity({ ...blankDraft(), water: [r.poly] }).ok).toBe(true);

    // A hairpin narrower than the river
    const hairpin = river([v(300, 300), v(600, 300), v(610, 310), v(600, 320), v(300, 320)], 80, bounds)!;
    expect(hairpin.ok).toBe(false);
    expect(river([v(-50, -50), v(-10, -90)], 40, bounds)).toBeNull(); // all off the map
    expect(river([v(300, 300), v(310, 300)], 40, bounds)).toBeNull(); // shorter than it is wide
  });

  it('never lets an edit make water that crosses itself', () => {
    const lake = [v(100, 100), v(300, 100), v(300, 300), v(100, 300)];
    const s = reduce(open(blankDraft()), { t: 'water.add', poly: lake });
    expect(s.history.present.water).toEqual([lake]);
    expect(s.selection).toEqual({ kind: 'water', index: 0 });
    const bow = [v(100, 100), v(300, 300), v(300, 100), v(100, 300)];
    expect(reduce(s, { t: 'water.add', poly: bow })).toBe(s);
    expect(reduce(s, { t: 'water.set', index: 0, poly: bow })).toBe(s);
    expect(reduce(s, { t: 'water.set', index: 0, poly: lake.slice(0, 2) })).toBe(s);
    const moved = reduce(s, { t: 'water.set', index: 0, poly: lake.with(2, v(350, 350)) });
    expect(moved.history.present.water[0]![2]).toEqual(v(350, 350));
  });
});
