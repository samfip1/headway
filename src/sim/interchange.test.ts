import { expect, test } from 'vitest';
import { DWELL_BASE, DWELL_PER_PASSENGER, INTERCHANGE_CAPACITY, STATION_CAPACITY } from '@/content/balance';
import { secondsToTicks } from './clock';
import { applyCommand } from './commands';
import { grant, inventoryInvariant } from './inventory';
import { capacityOf } from './queues';
import { demandEvery, makeWorld, run } from './testing';
import { dwellFor } from './trains';
import type { SimEvent, World } from './types';

const twoStations = () =>
  makeWorld({
    stations: [
      ['res', 100, 300],
      ['off', 500, 300],
    ],
  });
const place = (w: World, station: number) => {
  const ev: SimEvent[] = [];
  applyCommand(w, { t: 'interchange.place', station }, ev);
  return ev;
};

test('placing one spends an interchange, triples the capacity and announces the change', () => {
  const w = twoStations();
  grant(w, 'interchanges');
  const s = w.stations[0]!;
  const version = w.netVersion;
  expect(capacityOf(s)).toBe(STATION_CAPACITY);
  expect(place(w, s.id)).toEqual([{ tick: 0, e: 'netChanged', cause: 'interchange.place' }]);
  expect(s.interchange).toBe(true);
  expect(capacityOf(s)).toBe(INTERCHANGE_CAPACITY);
  expect([STATION_CAPACITY, INTERCHANGE_CAPACITY]).toEqual([6, 18]); // product spec: ×3
  expect(w.inv.interchanges).toBe(0);
  expect(inventoryInvariant(w)).toEqual([]);
  expect(w.netVersion).toBe(version); // routes don't depend on it, so nothing derived is rebuilt
});

test('the per-passenger part of a stop is halved at an interchange', () => {
  for (const n of [1, 6, 12])
    expect(dwellFor(n, true) - DWELL_BASE).toBeCloseTo((n * DWELL_PER_PASSENGER) / 2, 12);
});

test('rejected when the station already is one, when none are left, or for an unknown station', () => {
  const w = twoStations();
  grant(w, 'interchanges');
  place(w, 1);
  const reasons = (ev: SimEvent[]) => ev.map((e) => e.e === 'rejected' && e.reason);
  expect(reasons(place(w, 1))).toEqual(['notAllowed']); // already an interchange, and it stays one
  expect(reasons(place(w, 2))).toEqual(['noInterchange']);
  expect(reasons(place(w, 99))).toEqual(['unknownId']);
  expect(w.stations.map((s) => s.interchange)).toEqual([true, false]);
  expect([w.inv.interchanges, w.inv.owned.interchanges]).toEqual([0, 1]);
  expect(inventoryInvariant(w)).toEqual([]);
});

test('scenario: an interchange stops a saturating station crowding, where without one the game is lost', () => {
  // res 1 – off 2 on one line, a passenger every 2.07 s or so at each. Without the interchange the res queue keeps
  // passing 6 and its timer fills; with one placed on res at the start, the same seed peaks above 6 but never
  // reaches 18. The peak depends on the exact rate: at 2 s even the interchange overflows.
  const play = (interchange: boolean) => {
    const w = makeWorld({
      rules: { upgrades: 'none', ...demandEvery(2.07) },
      stations: [
        ['res', 100, 300],
        ['off', 500, 300],
      ],
      lines: [[0, 1]],
    });
    for (const s of w.stations) s.nextSpawnTick = 0;
    grant(w, 'interchanges');
    const res = w.stations[0]!;
    let peak = 0;
    const ev: SimEvent[] = [];
    for (let i = 0; i < secondsToTicks(120); i++) {
      ev.push(...run(w, 1, interchange ? { 0: [{ t: 'interchange.place', station: res.id }] } : {}));
      peak = Math.max(peak, res.waiting.length);
    }
    return { w, peak, crowding: ev.filter((e) => e.e === 'crowdStart' && e.station === res.id).length };
  };
  const without = play(false);
  expect(without.peak).toBeGreaterThan(STATION_CAPACITY);
  expect(without.w.status).toBe('over');
  expect(without.w.over?.cause).toBe(1);

  const withOne = play(true);
  expect(withOne.peak).toBeGreaterThan(STATION_CAPACITY); // the same pressure: it would have crowded
  expect(withOne.peak).toBeLessThanOrEqual(INTERCHANGE_CAPACITY);
  expect(withOne.crowding).toBe(0);
  expect(withOne.w.stations[0]!.crowd).toBe(0);
  expect(withOne.w.status).toBe('running');
  expect(inventoryInvariant(withOne.w)).toEqual([]);
});
