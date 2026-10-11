import { describe, expect, test } from 'vitest';
import {
  bbox,
  crossingsForPolyline,
  dist,
  dist2,
  distPointSegment,
  inWater,
  orient,
  pointInPolygon,
  polygonSelfIntersects,
  segmentPolygonCrossings,
  segmentsIntersect,
  waterSpans,
} from './geometry';
import { float, seedStreams } from './rng';
import type { Vec } from './types';

const v = (x: number, y: number): Vec => ({ x, y });
const square = (x0: number, y0: number, s: number) => [
  v(x0, y0),
  v(x0 + s, y0),
  v(x0 + s, y0 + s),
  v(x0, y0 + s),
];
const river = [v(40, -100), v(60, -100), v(60, 100), v(40, 100)]; // vertical band x 40–60

describe('primitives', () => {
  test('dist2, dist and orient', () => {
    expect(dist2(v(0, 0), v(3, 4))).toBe(25);
    expect(dist(v(0, 0), v(3, 4))).toBe(5);
    expect(orient(v(0, 0), v(1, 0), v(0, 1))).toBe(1);
    expect(orient(v(0, 0), v(1, 0), v(0, -1))).toBe(-1);
    expect(orient(v(0, 0), v(1, 0), v(2, 0))).toBe(0);
    expect(orient(v(0, 0), v(1, 0), v(2, 1e-10))).toBe(0); // within ε
  });

  test('distPointSegment: perpendicular, beyond either end, and a zero-length segment', () => {
    expect(distPointSegment(v(5, 3), v(0, 0), v(10, 0))).toBe(3);
    expect(distPointSegment(v(-3, 4), v(0, 0), v(10, 0))).toBe(5);
    expect(distPointSegment(v(13, 4), v(0, 0), v(10, 0))).toBe(5);
    expect(distPointSegment(v(3, 4), v(0, 0), v(0, 0))).toBe(5);
  });

  test('bbox, including an empty list', () => {
    expect(bbox([v(3, -1), v(-2, 5), v(0, 0)])).toEqual({ minX: -2, minY: -1, maxX: 3, maxY: 5 });
    expect(bbox([])).toEqual({ minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
  });
});

describe('segmentsIntersect', () => {
  test.each<[string, Vec[], boolean]>([
    ['proper crossing', [v(0, 0), v(10, 10), v(0, 10), v(10, 0)], true],
    ['disjoint', [v(0, 0), v(1, 1), v(5, 5), v(6, 7)], false],
    ['parallel, not collinear', [v(0, 0), v(10, 0), v(0, 1), v(10, 1)], false],
    ['T: an end on the other segment', [v(0, 0), v(10, 0), v(5, 0), v(5, 5)], true],
    ['shared endpoint', [v(0, 0), v(10, 0), v(10, 0), v(10, 5)], true],
    ['collinear overlap', [v(0, 0), v(10, 0), v(5, 0), v(15, 0)], true],
    ['collinear with a gap', [v(0, 0), v(4, 0), v(5, 0), v(9, 0)], false],
    ['c–d contains a–b (a and b on c–d)', [v(2, 0), v(3, 0), v(0, 0), v(9, 0)], true],
    ['d on a–b', [v(0, 0), v(10, 0), v(5, 5), v(5, 0)], true],
    ['b on c–d', [v(5, 5), v(5, 0), v(0, 0), v(10, 0)], true],
  ])('%s', (_name, [a, b, c, d], want) => {
    expect(segmentsIntersect(a!, b!, c!, d!)).toBe(want);
  });
});

describe('polygons', () => {
  test('pointInPolygon on a concave U: the notch is outside', () => {
    const u = [v(0, 0), v(30, 0), v(30, 30), v(20, 30), v(20, 10), v(10, 10), v(10, 30), v(0, 30)];
    expect(pointInPolygon(v(5, 20), u)).toBe(true);
    expect(pointInPolygon(v(15, 20), u)).toBe(false);
    expect(pointInPolygon(v(40, 5), u)).toBe(false);
  });

  test('polygonSelfIntersects: a bow-tie does, squares and triangles do not', () => {
    expect(polygonSelfIntersects([v(0, 0), v(10, 10), v(10, 0), v(0, 10)])).toBe(true);
    expect(polygonSelfIntersects(square(0, 0, 10))).toBe(false);
    expect(polygonSelfIntersects([v(0, 0), v(10, 0), v(5, 5)])).toBe(false);
  });
});

describe('water crossings', () => {
  test('a straight leg over a river costs 1; staying on one bank costs 0', () => {
    expect(segmentPolygonCrossings(v(0, 0), v(100, 0), river)).toBe(1);
    expect(segmentPolygonCrossings(v(0, 0), v(30, 50), river)).toBe(0);
  });

  test('two rivers cost 2', () => {
    expect(
      crossingsForPolyline(
        [v(0, 0), v(200, 0)],
        [river, [v(120, -100), v(140, -100), v(140, 100), v(120, 100)]],
      ),
    ).toBe(2);
  });

  test('grazing a corner is free; cutting through a corner costs 1', () => {
    const sq = square(10, 10, 10);
    expect(segmentPolygonCrossings(v(0, 20), v(20, 0), sq)).toBe(0); // touches only (10,10)
    expect(segmentPolygonCrossings(v(0, 0), v(30, 30), sq)).toBe(1); // enters at (10,10), leaves at (20,20)
  });

  test('running exactly along a shore is counted at most once, the same way in both directions', () => {
    const sq = square(0, 0, 10);
    const along = segmentPolygonCrossings(v(-5, 0), v(15, 0), sq);
    expect(along).toBeLessThanOrEqual(1);
    expect(segmentPolygonCrossings(v(15, 0), v(-5, 0), sq)).toBe(along);
  });

  test('nested polygons: an island inside a bay is land', () => {
    const bay = square(0, 0, 100);
    const island = square(40, 40, 20);
    const water = [bay, island];
    expect(inWater(v(50, 50), water)).toBe(false);
    expect(inWater(v(20, 50), water)).toBe(true);
    expect(crossingsForPolyline([v(-10, 50), v(50, 50)], water)).toBe(1); // shore to island
    expect(crossingsForPolyline([v(-10, 50), v(110, 50)], water)).toBe(2); // over the island: two channels
    expect(crossingsForPolyline([v(-10, 10), v(110, 10)], water)).toBe(1); // misses the island
  });

  test('waterSpans gives the wet stretches in order, one per channel, and none on dry land', () => {
    const bay = square(0, 0, 100);
    const water = [bay, square(40, 40, 20)]; // an island at x 40–60
    expect(waterSpans(v(-10, 50), v(110, 50), water)).toEqual([
      [1 / 12, 50 / 120],
      [70 / 120, 110 / 120],
    ]);
    expect(waterSpans(v(-10, 120), v(110, 120), water)).toEqual([]);
    expect(waterSpans(v(20, 20), v(30, 30), water)).toEqual([[0, 1]]); // all under water
  });

  test('an octilinear path whose bend lands in the water pays once', () => {
    expect(crossingsForPolyline([v(0, 0), v(50, 50), v(100, 50)], [river])).toBe(1);
  });

  // Land-to-land segments in general position: the boundary is hit an even number of times,
  // and every entry into the water is matched by an exit.
  test('property: 2 000 random land-to-land segments enter as often as they leave', () => {
    const r = seedStreams(31).map;
    const lake = [v(20, 20), v(80, 10), v(90, 60), v(60, 90), v(50, 50), v(15, 70)];
    const rnd = () => v(float(r) * 120 - 10, float(r) * 120 - 10);
    let tested = 0;
    while (tested < 2000) {
      const a = rnd();
      const b = rnd();
      if (pointInPolygon(a, lake) || pointInPolygon(b, lake)) continue;
      tested++;
      let hits = 0;
      for (let i = 0; i < lake.length; i++)
        if (segmentsIntersect(a, b, lake[i]!, lake[(i + 1) % lake.length]!)) hits++;
      expect(hits % 2).toBe(0);
      expect(segmentPolygonCrossings(a, b, lake)).toBe(segmentPolygonCrossings(b, a, lake));
      expect(segmentPolygonCrossings(a, b, lake)).toBe(hits / 2);
    }
  });
});
