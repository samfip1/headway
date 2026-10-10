import { describe, expect, test } from 'vitest';
import { cloneWorld, fnv1a64, hashWorld } from './hash';
import { demandEvery, makeWorld, run } from './testing';
import type { World } from './types';

/** A small running world with stations, a line, a train and waiting passengers. */
function sample(): World {
  const w = makeWorld({
    stations: [
      ['res', 100, 100],
      ['off', 400, 100],
      ['ret', 400, 400],
    ],
    lines: [[0, 1, 2]],
    rules: demandEvery(8),
    spawn: true,
  });
  run(w, 600);
  return w;
}

describe('fnv1a64', () => {
  test('matches the published FNV-1a 64 test vectors', () => {
    expect(fnv1a64('')).toBe('cbf29ce484222325');
    expect(fnv1a64('a')).toBe('af63dc4c8601ec8c');
    expect(fnv1a64('foobar')).toBe('85944171f73967e8');
  });
});

describe('hashWorld', () => {
  test('equal worlds hash equal; the same world built twice too', () => {
    expect(hashWorld(sample())).toBe(hashWorld(sample()));
    const w = sample();
    expect(hashWorld(cloneWorld(w))).toBe(hashWorld(w));
  });

  test('stable across runs and versions: a golden value (change it only on purpose)', () => {
    expect(hashWorld(makeWorld({ stations: [['res', 10.25, 20.5]] }))).toMatchInlineSnapshot(
      `"437828795e7772d6"`,
    );
  });

  test('preconditions: the sample has passengers waiting and a train with riders', () => {
    const w = sample();
    expect(w.stations.some((s) => s.waiting.length > 1)).toBe(true);
    expect(w.trains.length).toBeGreaterThan(0);
  });

  const mutations: [string, (w: World) => void][] = [
    ['tick', (w) => w.tick++],
    ['an rng stream', (w) => w.rng.demand.c++],
    ['a station position (1e-5)', (w) => (w.stations[0]!.pos.x += 1e-5)],
    ['a station symbol', (w) => (w.stations[0]!.symbol = 'hos')],
    ['the crowd timer', (w) => (w.stations[1]!.crowd += 0.001)],
    ['a waiting passenger', (w) => (w.stations.find((s) => s.waiting.length)!.waiting[0]!.dest = 'air')],
    [
      'the order of waiting passengers',
      (w) => void w.stations.find((s) => s.waiting.length > 1)!.waiting.reverse(),
    ],
    ['a line stop order', (w) => void w.lines[0]!.stops.reverse()],
    ['a loop flag', (w) => (w.lines[0]!.loop = !w.lines[0]!.loop)],
    ['a train position', (w) => (w.trains[0]!.dist += 0.01)],
    ['a train direction', (w) => (w.trains[0]!.dir = w.trains[0]!.dir === 1 ? -1 : 1)],
    ['a rider', (w) => void w.trains[0]!.riders.push({ id: 999, dest: 'res', origin: 1, bornTick: 0 })],
    ['an optional field appearing', (w) => (w.trains[0]!.to = 1)],
    ['inventory', (w) => w.inv.cars++],
    ['owned inventory', (w) => w.inv.owned.locos++],
    ['status', (w) => (w.status = 'over')],
    ['stats', (w) => w.stats.delivered++],
    ['nextId', (w) => w.nextId++],
  ];
  test.each(mutations)('changing %s changes the hash', (_, mutate) => {
    const w = sample();
    const before = hashWorld(w);
    mutate(w);
    expect(hashWorld(w)).not.toBe(before);
  });

  test('key insertion order and undefined-vs-absent do not matter', () => {
    const w = sample();
    const before = hashWorld(w);
    w.stations = w.stations.map((s) => Object.fromEntries(Object.entries(s).reverse()) as typeof s);
    w.inv = Object.fromEntries(Object.entries(w.inv).reverse()) as typeof w.inv;
    (w.trains[0] as { to?: number | undefined }).to = undefined; // a stray undefined, as a careless edit could leave
    expect(hashWorld(w)).toBe(before);
  });

  test('the city copy is not hashed (cityId is), and changes below 1e-6 round away', () => {
    const w = sample();
    const before = hashWorld(w);
    w.city = { ...w.city, name: 'Elsewhere' };
    expect(hashWorld(w)).toBe(before);
    w.stations[0]!.pos.x = 100;
    const whole = hashWorld(w);
    w.stations[0]!.pos.x = 100 + 1e-8;
    expect(hashWorld(w)).toBe(whole);
    w.cityId = 'elsewhere';
    expect(hashWorld(w)).not.toBe(whole);
  });
});

describe('cloneWorld', () => {
  test('shares nothing with the original', () => {
    const w = sample();
    const c = cloneWorld(w);
    const before = hashWorld(w);
    c.stations[0]!.pos.x = -1;
    c.trains[0]!.riders.length = 0;
    c.rng.map.a++;
    expect(hashWorld(w)).toBe(before);
    expect(c).not.toBe(w);
  });
});
