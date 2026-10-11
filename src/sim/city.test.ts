import { describe, expect, test } from 'vitest';
import { STATION_CAP } from '@/content/balance';
import { placementProblem, validateCity } from './city';
import { float, int, pick, seedStreams } from './rng';
import { fixtureCity } from './testing';

const valid = () => JSON.parse(JSON.stringify(fixtureCity())) as Record<string, any>;
const paths = (input: unknown, mode?: 'strict' | 'lenient') => {
  const r = validateCity(input, mode);
  return r.ok ? [] : r.errors.map((e) => e.path);
};
const square = (x: number, y: number, s: number) => [
  { x, y },
  { x: x + s, y },
  { x: x + s, y: y + s },
  { x, y: y + s },
];

test('the fixture city is valid, and the result is a fresh copy', () => {
  const input = valid();
  const r = validateCity(input);
  expect(r).toEqual({ ok: true, city: fixtureCity() });
  expect(r.ok && r.city.water).not.toBe(input.water);
});

describe('malformed cities report the exact path', () => {
  test.each<[string, (c: Record<string, any>) => unknown, string]>([
    ['not an object', () => null, ''],
    ['an array', () => [], ''],
    ['empty name', (c) => ({ ...c, name: '' }), 'name'],
    ['name too long', (c) => ({ ...c, name: 'x'.repeat(41) }), 'name'],
    ['id with spaces', (c) => ({ ...c, id: 'my city' }), 'id'],
    ['bounds missing', (c) => ({ ...c, bounds: undefined }), 'bounds'],
    ['negative width', (c) => ({ ...c, bounds: { w: -5, h: 600 } }), 'bounds.w'],
    ['centre outside the bounds', (c) => ({ ...c, center: { x: 2000, y: 10 } }), 'center'],
    ['coordinate as a string', (c) => ({ ...c, center: { x: '5', y: 10 } }), 'center.x'],
    ['unknown crossing skin', (c) => ({ ...c, crossingSkin: 'ferry' }), 'crossingSkin'],
    ['tagline too long', (c) => ({ ...c, tagline: 'x'.repeat(81) }), 'tagline'],
    ['empty tagline', (c) => ({ ...c, tagline: '' }), 'tagline'],
    ['accent as a colour, not a token name', (c) => ({ ...c, accent: '#ff0000' }), 'accent'],
    ['ambient not an object', (c) => ({ ...c, ambient: 'water' }), 'ambient'],
    ['unknown ambient layer', (c) => ({ ...c, ambient: { layer: 'jazz' } }), 'ambient.layer'],
    ['unknown ambient key', (c) => ({ ...c, ambient: { layer: 'water', volume: 2 } }), 'ambient.volume'],
    ['ambient hum out of range', (c) => ({ ...c, ambient: { layer: 'wind', hum: 5000 } }), 'ambient.hum'],
    ['water not a list', (c) => ({ ...c, water: {} }), 'water'],
    [
      'a two-point polygon',
      (c) => ({
        ...c,
        water: [
          [
            { x: 1, y: 1 },
            { x: 2, y: 2 },
          ],
        ],
      }),
      'water[0]',
    ],
    [
      'a vertex outside the bounds',
      (c) => ({
        ...c,
        water: [
          [
            { x: 1, y: 1 },
            { x: 5000, y: 2 },
            { x: 3, y: 9 },
          ],
        ],
      }),
      'water[0][1]',
    ],
    [
      'a bow-tie polygon',
      (c) => ({
        ...c,
        water: [
          [
            { x: 0, y: 0 },
            { x: 10, y: 10 },
            { x: 10, y: 0 },
            { x: 0, y: 10 },
          ],
        ],
      }),
      'water[0]',
    ],
    [
      '65 water polygons',
      (c) => ({ ...c, water: Array.from({ length: 65 }, () => square(1, 1, 5)) }),
      'water',
    ],
    [
      '513 vertices',
      (c) => ({ ...c, water: [Array.from({ length: 513 }, (_, i) => ({ x: i, y: 1 }))] }),
      'water[0]',
    ],
    ['no lines at the start', (c) => ({ ...c, start: { ...c.start, lines: 0 } }), 'start.lines'],
    ['half a locomotive', (c) => ({ ...c, start: { ...c.start, locos: 1.5 } }), 'start.locos'],
    ['more starting lines than maxLines', (c) => ({ ...c, maxLines: 2 }), 'start.lines'],
    ['maxLines 8', (c) => ({ ...c, maxLines: 8 }), 'maxLines'],
    ['growth radius 0', (c) => ({ ...c, growth: { r0: 0, rPerWeek: 40 } }), 'growth.r0'],
    ['zones not an object', (c) => ({ ...c, landmarkZones: 'everywhere' }), 'landmarkZones'],
    [
      'a zone for a common symbol',
      (c) => ({ ...c, landmarkZones: { res: square(1, 1, 50) } }),
      'landmarkZones.res',
    ],
    [
      'a zone outside the bounds',
      (c) => ({ ...c, landmarkZones: { air: square(990, 10, 50) } }),
      'landmarkZones.air[1]',
    ],
  ])('%s', (_name, mutate, path) => {
    expect(paths(mutate(valid()))).toContain(path);
  });
});

describe('unknown keys', () => {
  test('strict mode rejects them at any depth; lenient mode ignores and drops them', () => {
    const c = { ...valid(), colour: 'red', bounds: { w: 1000, h: 600, d: 3 } };
    expect(paths(c, 'strict')).toEqual(['colour', 'bounds.d']);
    const r = validateCity(c, 'lenient');
    expect(r.ok && Object.keys(r.city)).not.toContain('colour');
    expect(r.ok && r.city.bounds).toEqual({ w: 1000, h: 600 });
  });

  test('a __proto__ key from JSON never reaches the result', () => {
    const r = validateCity(
      JSON.parse(`{ "__proto__": { "polluted": 1 }, ${JSON.stringify(valid()).slice(1)}`),
      'lenient',
    );
    expect(r.ok).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(r.ok && Object.getPrototypeOf(r.city)).toBe(Object.prototype);
  });

  test('zones for landmarks are kept', () => {
    const r = validateCity({ ...valid(), landmarkZones: { air: square(800, 50, 100) } });
    expect(r.ok && r.city.landmarkZones).toEqual({ air: square(800, 50, 100) });
  });
});

test('every error has a path and a readable message', () => {
  const r = validateCity({ id: 5, water: 'x', start: [] });
  expect(r.ok).toBe(false);
  for (const e of r.ok ? [] : r.errors) {
    expect(typeof e.path).toBe('string');
    expect(e.message.length).toBeGreaterThan(5);
  }
});

// Never throws, on random JSON and on random corruptions of a valid city.
test('fuzz: 2 000 hostile inputs, no throw, always a well-formed result', () => {
  const r = seedStreams(404).map;
  const junk = (depth: number): unknown => {
    switch (int(r, 0, depth > 3 ? 4 : 7)) {
      case 0:
        return null;
      case 1:
        return float(r) * 2e6 - 1e6;
      case 2:
        return pick(r, ['', 'bridge', 'x'.repeat(100), '__proto__', 'water']);
      case 3:
        return int(r, 0, 1) === 1;
      case 4:
        return pick(r, [0, -1, 7, 1e308, -0]);
      case 5:
        return Array.from({ length: int(r, 0, 5) }, () => junk(depth + 1));
      default: {
        const o: Record<string, unknown> = {};
        for (let i = int(r, 0, 4); i > 0; i--)
          o[pick(r, ['x', 'y', 'w', 'h', 'water', 'start', 'lines', 'r0', 'air'])] = junk(depth + 1);
        return o;
      }
    }
  };
  const corrupt = () => {
    const c = valid();
    const keys = Object.keys(c);
    for (let i = int(r, 1, 3); i > 0; i--) c[pick(r, keys)] = junk(1);
    return c;
  };
  for (let i = 0; i < 2000; i++) {
    const input = i % 2 ? junk(0) : corrupt();
    let result: ReturnType<typeof validateCity> | undefined;
    expect(() => (result = validateCity(input, i % 3 ? 'strict' : 'lenient'))).not.toThrow();
    expect(
      result!.ok || result!.errors.every((e) => typeof e.path === 'string' && e.message.length > 0),
    ).toBe(true);
  }
});

describe('preset stations (CITY-002)', () => {
  const at = (x: number, y: number, symbol = 'res', week = 1) => ({ pos: { x, y }, symbol, week });

  test('kept as given, in order', () => {
    const stations = [at(200, 200, 'ret'), at(300, 200, 'hos', 4)];
    const r = validateCity({ ...valid(), stations });
    expect(r.ok && r.city.stations).toEqual(stations);
  });

  test.each<[string, unknown[], string]>([
    ['in the river', [at(200, 200), at(580, 300)], 'stations[1].pos'],
    ['too near the edge', [at(20, 300)], 'stations[0].pos'],
    ['too close to the one before', [at(200, 200), at(240, 200)], 'stations[1].pos'],
    ['off the map', [at(2000, 300)], 'stations[0].pos'],
    ['an unknown symbol', [at(200, 200, 'zoo')], 'stations[0].symbol'],
    ['week 0', [at(200, 200, 'res', 0)], 'stations[0].week'],
    ['a week that is not whole', [at(200, 200, 'res', 1.5)], 'stations[0].week'],
  ])('%s', (_, stations, path) => {
    expect(paths({ ...valid(), stations })).toEqual([path]);
  });

  test('no more than a city ever shows', () => {
    const many = Array.from({ length: STATION_CAP + 1 }, (_, i) =>
      at(60 + (i % 6) * 80, 60 + Math.floor(i / 6) * 80),
    );
    expect(paths({ ...valid(), stations: many })).toEqual(['stations']);
  });

  test('the placement rules are the game’s', () => {
    const city = fixtureCity();
    expect(placementProblem(city, { x: 200, y: 200 }, [])).toBeNull();
    expect(placementProblem(city, { x: 39, y: 200 }, [])).toBe('edge');
    expect(placementProblem(city, { x: 580, y: 200 }, [])).toBe('water');
    expect(placementProblem(city, { x: 200, y: 200 }, [{ x: 269, y: 200 }])).toBe('close');
    expect(placementProblem(city, { x: 200, y: 200 }, [{ x: 270, y: 200 }])).toBeNull();
  });
});
