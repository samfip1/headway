import { expect, expectTypeOf, test } from 'vitest';
import type { CityConfig, ModeRules, World } from './types';
import { createWorld } from './world';

const city: CityConfig = {
  id: 'testville',
  name: 'Testville',
  bounds: { w: 1600, h: 1000 },
  center: { x: 800, y: 500 },
  water: [
    [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 0, y: 200 },
    ],
  ],
  crossingSkin: 'bridge',
  start: { lines: 3, locos: 3, cars: 0, crossings: 2, interchanges: 0 },
  maxLines: 5,
  growth: { r0: 150, rPerWeek: 40 },
};
const rules: ModeRules = {
  gameOver: true,
  unlimited: false,
  upgrades: 'weekly',
  overflow: 'timer',
  tides: false,
  editableMap: false,
  demandScale: 1,
};

test('createWorld returns an empty running world with the city inventory', () => {
  expect(createWorld(42, city, rules)).toMatchInlineSnapshot(`
    {
      "city": {
        "bounds": {
          "h": 1000,
          "w": 1600,
        },
        "center": {
          "x": 800,
          "y": 500,
        },
        "crossingSkin": "bridge",
        "growth": {
          "r0": 150,
          "rPerWeek": 40,
        },
        "id": "testville",
        "maxLines": 5,
        "name": "Testville",
        "start": {
          "cars": 0,
          "crossings": 2,
          "interchanges": 0,
          "lines": 3,
          "locos": 3,
        },
        "water": [
          [
            {
              "x": 0,
              "y": 0,
            },
            {
              "x": 200,
              "y": 0,
            },
            {
              "x": 0,
              "y": 200,
            },
          ],
        ],
      },
      "cityId": "testville",
      "inv": {
        "cars": 0,
        "crossings": 2,
        "interchanges": 0,
        "lines": 3,
        "locos": 3,
        "owned": {
          "cars": 0,
          "crossings": 2,
          "interchanges": 0,
          "lines": 3,
          "locos": 3,
        },
      },
      "lines": [],
      "netVersion": 0,
      "nextId": 1,
      "nextStationTick": 0,
      "offer": null,
      "over": null,
      "rng": {
        "demand": {
          "a": 908029994,
          "b": -1646539313,
          "c": 61750332,
          "d": 1864543335,
        },
        "map": {
          "a": 551831576,
          "b": 144025891,
          "c": 322543647,
          "d": -1260157926,
        },
        "offers": {
          "a": -1843988160,
          "b": -1970472176,
          "c": 473458796,
          "d": 124828749,
        },
      },
      "rules": {
        "demandScale": 1,
        "editableMap": false,
        "gameOver": true,
        "overflow": "timer",
        "tides": false,
        "unlimited": false,
        "upgrades": "weekly",
      },
      "seed": 42,
      "stations": [],
      "stats": {
        "delivered": 0,
        "lines": {},
        "lost": 0,
        "spawned": 0,
        "stations": {},
        "transfers": 0,
        "weekly": [],
      },
      "status": "running",
      "tick": 0,
      "trains": [],
      "v": 1,
    }
  `);
});

test('the world owns copies of the city inventory and rules', () => {
  const w = createWorld(1, city, rules);
  w.inv.locos = 0;
  w.rules.demandScale = 9;
  expect(city.start.locos).toBe(3);
  expect(rules.demandScale).toBe(1);
});

test('a populated world survives a JSON round trip unchanged', () => {
  const w = createWorld(7, city, {
    ...rules,
    lineCap: 3,
    objective: { kind: 'deliver', n: 500, withinWeeks: 8 },
  });
  const pax = { id: 9, dest: 'off' as const, origin: 1, bornTick: 30 };
  w.stations.push(
    {
      id: 1,
      pos: { x: 790.5, y: 512.25 },
      symbol: 'res',
      bornTick: 0,
      waiting: [pax],
      interchange: false,
      crowd: 0.125,
      nextSpawnTick: 90,
    },
    {
      id: 2,
      pos: { x: 900, y: 480 },
      symbol: 'off',
      bornTick: 0,
      waiting: [],
      interchange: true,
      crowd: 0,
      nextSpawnTick: 120,
    },
  );
  w.lines.push({ id: 3, slot: 0, stops: [1, 2], loop: false, crossings: 1 });
  w.trains.push({
    id: 4,
    line: 3,
    dist: 12.5,
    dir: -1,
    speed: 85,
    dwell: 0,
    cars: 1,
    riders: [{ ...pax, id: 10 }],
    prev: { x: 795, y: 510 },
  });
  w.offer = { options: ['crossings', 'line'] };
  w.stats.stations[1] = { spawned: 2, delivered: 0, peakWaiting: 1, crowdSeconds: 0.5 };
  w.stats.lines[3] = { riders: 1, deliveries: 0, distance: 12.5 };
  w.stats.weekly.push({ delivered: 0, waiting: 1, lines: 1, trains: 1 });
  w.over = {
    score: 0,
    ticks: 300,
    cause: 1,
    busiest: [1, 2],
    topLines: [{ line: 3, share: 1 }],
    weekly: w.stats.weekly,
  };

  expect(JSON.parse(JSON.stringify(w))).toStrictEqual(w);
});

// Compile-time check (`npm run typecheck`): World holds only JSON-representable data.
type JsonSafe<T> = T extends string | number | boolean | null
  ? true
  : T extends (...args: never[]) => unknown
    ? false // functions, and through their methods Map, Set, Date and class instances
    : T extends readonly (infer U)[]
      ? JsonSafe<U>
      : T extends object
        ? false extends { [K in keyof T]-?: JsonSafe<OptionalValue<T, K>> }[keyof T]
          ? false
          : true
        : false; // undefined, bigint, symbol
// An absent optional property is fine in JSON; a required one holding undefined is not.
type OptionalValue<T, K extends keyof T> = {} extends Pick<T, K> ? Exclude<T[K], undefined> : T[K];

test('World is JSON-safe by type', () => {
  expectTypeOf<JsonSafe<World>>().toEqualTypeOf<true>();
  // The checker itself must reject what JSON would lose:
  expectTypeOf<JsonSafe<{ a: Map<number, number> }>>().toEqualTypeOf<false>();
  expectTypeOf<JsonSafe<{ a: Set<number> }>>().toEqualTypeOf<false>();
  expectTypeOf<JsonSafe<{ a: Date }>>().toEqualTypeOf<false>();
  expectTypeOf<JsonSafe<{ a: () => void }>>().toEqualTypeOf<false>();
  expectTypeOf<JsonSafe<{ a: { b: bigint }[] }>>().toEqualTypeOf<false>();
  expectTypeOf<JsonSafe<{ a: undefined }>>().toEqualTypeOf<false>();
});
