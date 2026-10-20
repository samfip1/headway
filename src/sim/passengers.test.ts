import { describe, expect, test } from 'vitest';
import { PASSENGER_INTERVAL_JITTER, TICK_HZ } from '@/content/balance';
import { NEVER, TICKS_PER_WEEK } from './clock';
import { nextPassengerTick, passengerSeconds } from './passengers';
import { pick, seedStreams } from './rng';
import { demandEvery, fixtureCity, makeWorld, run } from './testing';
import type { Command, Symbol, World } from './types';

const inWeek = (week: number, demandScale = 1) => {
  const w = makeWorld({ rules: { demandScale } });
  w.tick = (week - 1) * TICKS_PER_WEEK;
  return w;
};

test('the passenger interval is max(2.2, 34 · 0.92^week) / demandScale seconds before the tides', () => {
  expect(passengerSeconds(inWeek(1))).toBeCloseTo(31.28);
  expect(passengerSeconds(inWeek(10))).toBeCloseTo(14.7692, 3);
  expect(passengerSeconds(inWeek(40))).toBe(2.2);
  expect(passengerSeconds(inWeek(1, 2))).toBeCloseTo(15.64);
});

test('the next passenger is one interval away, ±30 %, using one demand draw', () => {
  const w = inWeek(4);
  const seconds = passengerSeconds(w);
  for (let i = 0; i < 200; i++) {
    const before = { ...w.rng.demand };
    const ratio = (nextPassengerTick(w, 'off') - w.tick) / (seconds * TICK_HZ);
    expect(Math.abs(ratio - 1)).toBeLessThanOrEqual(PASSENGER_INTERVAL_JITTER + 0.01);
    expect(w.rng.demand).not.toEqual(before);
  }
});

const NO_PAUSE = { upgrades: 'none' as const, gameOver: false };

/** n fixed stations (cycling `symbols`) that spawn passengers; no new stations arrive. */
function busyCity(n: number, symbols: readonly Symbol[] = ['res', 'off', 'ret'], rules = {}): World {
  const w = makeWorld({
    spawn: true,
    rules: { ...NO_PAUSE, ...rules },
    stations: Array.from({ length: n }, (_, i) => [
      symbols[i % symbols.length]!,
      50 + (i % 10) * 90,
      50 + Math.floor(i / 10) * 90,
    ]),
  });
  w.nextStationTick = NEVER;
  return w;
}
const waitingCount = (w: World) => w.stations.reduce((n, s) => n + s.waiting.length, 0);

describe('spawning', () => {
  test.each([1, 10])('week %i: 60 stations over 60 s spawn at the balance rate, ±10 %', (week) => {
    const w = busyCity(60);
    w.tick = (week - 1) * TICKS_PER_WEEK;
    run(w, 30 * TICK_HZ); // let each station settle into its own rhythm
    const before = waitingCount(w);
    run(w, 60 * TICK_HZ);
    const expected = (60 * 60) / passengerSeconds(w);
    expect((waitingCount(w) - before) / expected).toBeGreaterThan(0.9);
    expect((waitingCount(w) - before) / expected).toBeLessThan(1.1);
  });

  test('each passenger is new, from its station, bound for another symbol in the city', () => {
    const w = busyCity(9, undefined, demandEvery(8));
    const firstId = w.nextId;
    run(w, 60 * TICK_HZ);
    const all = w.stations.flatMap((s) => s.waiting.map((p) => ({ p, s })));
    expect(all.length).toBeGreaterThan(50);
    expect(new Set(all.map(({ p }) => p.id)).size).toBe(all.length);
    for (const { p, s } of all) {
      expect(p.id).toBeGreaterThanOrEqual(firstId);
      expect(p.origin).toBe(s.id);
      expect(p.dest).not.toBe(s.symbol);
      expect(['res', 'off', 'ret']).toContain(p.dest);
      expect(p.bornTick).toBeLessThanOrEqual(w.tick);
    }
  });

  test('demandScale 0 (Zen) spawns nothing, and stores no Infinity', () => {
    const zen = { ...NO_PAUSE, demandScale: 0 };
    const w = makeWorld({ spawn: true, rules: zen }); // stations arrive as in a real game
    run(w, 2 * 60 * TICK_HZ);
    expect(w.stations.length).toBeGreaterThan(5);
    expect(waitingCount(w)).toBe(0);
    for (const s of w.stations) expect(s.nextSpawnTick).toBe(NEVER);
    expect(JSON.parse(JSON.stringify(w))).toEqual(w);
    const fixed = busyCity(9, undefined, zen); // even stations set up as already due
    run(fixed, 60 * TICK_HZ);
    expect(waitingCount(fixed)).toBe(0);
  });

  test('a city with nothing else to visit spawns nobody, but draws exactly as much', () => {
    const lonely = busyCity(9, ['res']);
    const mixed = busyCity(9);
    run(lonely, 60 * TICK_HZ);
    run(mixed, 60 * TICK_HZ);
    expect(waitingCount(lonely)).toBe(0);
    expect(waitingCount(mixed)).toBeGreaterThan(0);
    expect(lonely.rng.demand).toEqual(mixed.rng.demand);
  });
});

// PASS-001 acceptance: deterministic and independent of the player.
test('the same seed brings the same passengers over 10 minutes, whatever the player builds', () => {
  const city = { ...fixtureCity(), start: { ...fixtureCity().start, locos: 0 } }; // no trains: nobody leaves a station
  const passengers = (w: World) => w.stations.map((s) => s.waiting.map((p) => [p.bornTick, p.dest]));
  const rules = { ...NO_PAUSE, ...demandEvery(8) };
  const calm = makeWorld({ seed: 5, spawn: true, city, rules });
  run(calm, 10 * 60 * TICK_HZ);

  const busy = makeWorld({ seed: 5, spawn: true, city, rules });
  const r = seedStreams(77).map; // the test's own choices
  let built = 0;
  for (let tick = 0; tick < 10 * 60 * TICK_HZ; tick++) {
    const ids = busy.stations.map((s) => s.id);
    const line = busy.lines.length ? pick(r, busy.lines).id : -1;
    const act: Command[] =
      tick % 97 || ids.length < 3
        ? []
        : [
            pick<Command>(r, [
              { t: 'line.create', stops: [pick(r, ids), pick(r, ids), pick(r, ids)] },
              { t: 'line.extend', line, end: 'tail', stop: pick(r, ids) },
              { t: 'line.delete', line },
            ]),
          ];
    run(busy, 1, { [busy.tick]: act });
    built = Math.max(built, busy.lines.length);
  }
  expect(built).toBeGreaterThan(0); // the player really did build
  expect(waitingCount(calm)).toBeGreaterThan(500);
  expect(passengers(busy)).toEqual(passengers(calm));
  expect(busy.rng.demand).toEqual(calm.rng.demand);
});
