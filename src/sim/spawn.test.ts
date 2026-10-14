import { describe, expect, test } from 'vitest';
import {
  COMMON_SYMBOL_WEIGHTS,
  LANDMARK_UNLOCK_WEEK,
  STATION_CAP,
  STATION_INTERVAL_JITTER,
  TICK_HZ,
} from '@/content/balance';
import { LANDMARKS } from './city';
import { clockOf, TICKS_PER_WEEK } from './clock';
import { stationInterval } from '@/content/balance';
import { pick, seedStreams } from './rng';
import { step } from './step';
import { fixtureCity, makeWorld } from './testing';
import type { Command, PresetStation, SimEvent, World } from './types';

const THIRTY_MINUTES = 30 * 60 * TICK_HZ;
const fresh = (seed = 1, upgrades: 'none' | 'weekly' = 'none') =>
  makeWorld({ seed, spawn: true, rules: { upgrades, gameOver: false } }); // nobody carries passengers: stations overflow
const list = (w: World) => w.stations.map((s) => [s.bornTick, s.symbol, s.pos.x, s.pos.y, s.nextSpawnTick]);

/** Step until the clock reaches `ticks`; `act` supplies each step's commands (and must answer weekly offers). */
function play(w: World, ticks: number, act: (w: World) => Command[] = () => []): SimEvent[] {
  const ev: SimEvent[] = [];
  for (let n = 0; w.tick < ticks; n++) {
    if (n > 2 * ticks) throw new Error(`play: the world stopped advancing at tick ${w.tick}`);
    step(w, act(w), ev);
  }
  return ev;
}

test('the opening trio arrives on the first tick: residential, office, retail', () => {
  const w = fresh();
  const ev: SimEvent[] = [];
  step(w, [], ev);
  expect(w.stations.map((s) => s.symbol)).toEqual(['res', 'off', 'ret']);
  expect(ev.map((e) => e.e)).toEqual(['stationSpawned', 'stationSpawned', 'stationSpawned']);
  expect(w.netVersion).toBe(3);
  for (const s of w.stations) expect(s.nextSpawnTick).toBeGreaterThan(w.tick);
});

describe('the schedule', () => {
  test('the interval is max(8, 36 − 1.6 · week) seconds', () => {
    expect(stationInterval(1)).toBeCloseTo(34.4);
    expect(stationInterval(5)).toBeCloseTo(28);
    expect(stationInterval(18)).toBe(8);
    expect(stationInterval(40)).toBe(8);
  });

  test('every gap between spawns is that interval, ±20 %', () => {
    const w = fresh(2);
    const ratios: number[] = [];
    for (let i = 0; i < THIRTY_MINUTES && w.stations.length < STATION_CAP; i++) {
      const before = w.nextStationTick;
      step(w, [], []);
      if (w.nextStationTick === before) continue;
      const ratio = (w.nextStationTick - w.tick) / (stationInterval(clockOf(w.tick).week) * TICK_HZ);
      expect(Math.abs(ratio - 1)).toBeLessThanOrEqual(STATION_INTERVAL_JITTER + 0.01);
      ratios.push(ratio);
    }
    expect(ratios.length).toBeGreaterThan(40);
    expect(Math.min(...ratios)).toBeLessThan(0.9); // jittered, not fixed
    expect(Math.max(...ratios)).toBeGreaterThan(1.1);
  });

  test('spawning stops at the station cap, and then draws nothing', () => {
    const w = fresh(3);
    play(w, THIRTY_MINUTES);
    expect(w.stations).toHaveLength(STATION_CAP);
    const map = { ...w.rng.map };
    play(w, THIRTY_MINUTES + 5000);
    expect(w.stations).toHaveLength(STATION_CAP);
    expect(w.rng.map).toEqual(map);
  });
});

test('symbols: commons follow the weights; landmarks from week 2, each once, at most one a week', () => {
  const commons: Record<string, number> = { res: 0, off: 0, ret: 0 };
  let landmarks = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const w = fresh(seed);
    play(w, THIRTY_MINUTES);
    const marks = w.stations.filter((s) => LANDMARKS.includes(s.symbol));
    expect(new Set(marks.map((s) => s.symbol)).size).toBe(marks.length);
    const weeks = marks.map((s) => clockOf(s.bornTick).week);
    expect(new Set(weeks).size).toBe(weeks.length);
    for (const week of weeks) expect(week).toBeGreaterThanOrEqual(LANDMARK_UNLOCK_WEEK);
    landmarks += marks.length;
    for (const s of w.stations.slice(3)) if (s.symbol in commons) commons[s.symbol]!++;
  }
  const total = commons.res! + commons.off! + commons.ret!;
  for (const [sym, weight] of Object.entries(COMMON_SYMBOL_WEIGHTS))
    expect(commons[sym]! / total).toBeCloseTo(weight, 1);
  expect(landmarks).toBeGreaterThan(20); // ≈ 30 % of the ~6 weeks each city has before the cap, over 20 seeds
}, 60_000);

// STATION-002 acceptance, and the product spec's promise: one seed, one city, whatever the player does.
test('the same seed grows the same city across 30 minutes, whatever the player builds or picks', () => {
  const calm = fresh(42, 'weekly');
  play(calm, THIRTY_MINUTES, (w) =>
    w.status === 'awaitingUpgrade' ? [{ t: 'upgrade.choose', pick: 0 }] : [],
  );

  const busy = fresh(42, 'weekly');
  const r = seedStreams(77).map; // the test's own choices, not the world's streams
  let stalled = 0;
  play(busy, THIRTY_MINUTES, (w) => {
    if (w.status === 'awaitingUpgrade') return ++stalled % 30 ? [] : [{ t: 'upgrade.choose', pick: 1 }]; // dawdles
    if (w.tick % 97 || w.stations.length < 3) return [];
    const ids = w.stations.map((s) => s.id);
    const line = w.lines.length ? pick(r, w.lines).id : -1;
    return [
      pick<Command>(r, [
        { t: 'line.create', stops: [pick(r, ids), pick(r, ids), pick(r, ids)] },
        { t: 'line.extend', line, end: 'tail', stop: pick(r, ids) },
        { t: 'line.removeStop', line, stop: pick(r, ids) },
        { t: 'line.delete', line },
        { t: 'train.add', line, near: pick(r, ids) },
      ]),
    ];
  });
  expect(busy.lines.length + busy.trains.length).toBeGreaterThan(0); // the player really did build
  expect(list(busy)).toEqual(list(calm));
  expect(calm.stations).toHaveLength(STATION_CAP);

  const other = fresh(43, 'weekly');
  play(other, THIRTY_MINUTES, (w) =>
    w.status === 'awaitingUpgrade' ? [{ t: 'upgrade.choose', pick: 0 }] : [],
  );
  expect(list(other)).not.toEqual(list(calm));
});

describe('preset stations (CITY-002)', () => {
  // Five on the fixture's west bank, the fifth not before week 3
  const presets = (): PresetStation[] => [
    { pos: { x: 200, y: 200 }, symbol: 'ret', week: 1 },
    { pos: { x: 300, y: 200 }, symbol: 'res', week: 1 },
    { pos: { x: 400, y: 200 }, symbol: 'off', week: 1 },
    { pos: { x: 200, y: 400 }, symbol: 'hos', week: 1 },
    { pos: { x: 400, y: 400 }, symbol: 'res', week: 3 },
  ];
  const preset = (seed = 1) =>
    makeWorld({
      seed,
      spawn: true,
      city: { ...fixtureCity(), stations: presets() },
      rules: { gameOver: false, upgrades: 'none' },
    });

  test('the first three open the game, as placed and in their order', () => {
    const w = preset();
    step(w, [], []);
    expect(w.stations.map((s) => [s.symbol, s.pos.x, s.pos.y])).toEqual([
      ['ret', 200, 200],
      ['res', 300, 200],
      ['off', 400, 200],
    ]);
  });

  test('the rest come one at a time, none before its week, and then no more', () => {
    const w = preset();
    play(w, TICKS_PER_WEEK * 2);
    expect(w.stations.map((s) => s.symbol)).toEqual(['ret', 'res', 'off', 'hos']); // the fifth waits for week 3
    play(w, TICKS_PER_WEEK * 6);
    const born = w.stations.map((s) => clockOf(s.bornTick).week);
    expect(w.stations.map((s) => s.symbol)).toEqual(['ret', 'res', 'off', 'hos', 'res']);
    expect(born[4]).toBe(3);
    expect(w.presetNext).toBe(5);
  });

  test('every seed gets the same stations, at the same places', () => {
    const at = (seed: number) => {
      const w = preset(seed);
      play(w, TICKS_PER_WEEK * 4);
      return w.stations.map((s) => [s.symbol, s.pos.x, s.pos.y]);
    };
    expect(at(2)).toEqual(at(9));
  });

  test('an empty list is a generated map', () => {
    const w = makeWorld({ spawn: true, city: { ...fixtureCity(), stations: [] } });
    step(w, [], []);
    expect(w.stations.map((s) => s.symbol)).toEqual(['res', 'off', 'ret']);
    expect(w.presetNext).toBeUndefined();
  });
});
