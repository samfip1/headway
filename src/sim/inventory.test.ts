import { beforeEach, describe, expect, test } from 'vitest';
import { canSpend, grant, inventoryInvariant, refund, spend } from './inventory';
import { int, pick, seedStreams } from './rng';
import { fixtureCity, testRules } from './testing';
import type { CityConfig, ResourceKind, World } from './types';
import { createWorld } from './world';

const city: CityConfig = {
  ...fixtureCity(),
  start: { lines: 3, locos: 3, cars: 1, crossings: 2, interchanges: 1 },
};
const classic = testRules;

let w: World;
beforeEach(() => {
  w = createWorld(1, city, classic);
});

describe('spend and refund', () => {
  test('a new world owns exactly its starting inventory', () => {
    expect(w.inv.owned).toEqual(city.start);
    expect(inventoryInvariant(w)).toEqual([]);
  });

  test('spending stops at zero and changes nothing when short', () => {
    expect(spend(w, 'locos', 2)).toBe(true);
    expect(canSpend(w, 'locos', 2)).toBe(false);
    expect(spend(w, 'locos', 2)).toBe(false);
    expect(w.inv.locos).toBe(1);
    expect(spend(w, 'locos')).toBe(true);
    expect(spend(w, 'locos')).toBe(false);
    expect(w.inv.locos).toBe(0);
  });

  test('a refund returns what was spent but never more than is owned', () => {
    spend(w, 'crossings', 2);
    refund(w, 'crossings');
    expect(w.inv.crossings).toBe(1);
    refund(w, 'crossings', 5);
    expect(w.inv.crossings).toBe(2);
  });

  test('grant raises owned and available together', () => {
    grant(w, 'locos');
    expect(w.inv.locos).toBe(4);
    expect(w.inv.owned.locos).toBe(4);
    spend(w, 'locos', 4);
    refund(w, 'locos', 4);
    expect(w.inv.locos).toBe(4);
  });

  test('Zen (unlimited): spending always succeeds and never uses anything up', () => {
    w = createWorld(1, city, { ...classic, unlimited: true });
    for (let i = 0; i < 50; i++) expect(spend(w, 'interchanges', 3)).toBe(true);
    refund(w, 'interchanges', 9);
    expect(w.inv.interchanges).toBe(1);
  });
});

describe('inventoryInvariant', () => {
  test('reports resources in use that were never spent', () => {
    w.trains.push({
      id: 1,
      line: null,
      dist: 0,
      dir: 1,
      speed: 0,
      dwell: 0,
      cars: 0,
      riders: [],
      prev: { x: 0, y: 0 },
    });
    expect(inventoryInvariant(w)).toEqual(['locos: available 3 + in use 1 ≠ owned 3']);
  });

  // Plays the game's resource moves at random, only touching the world the way handlers will:
  // spend before creating something, refund after removing it.
  test('holds after 2 000 random operations, and no count ever goes negative', () => {
    const r = seedStreams(2026).map;
    let next = 100;
    const ops: Record<string, () => void> = {
      addLine: () => {
        if (spend(w, 'lines')) w.lines.push({ id: next++, slot: 0, stops: [], loop: false, crossings: 0 });
      },
      useCrossing: () => {
        const l = w.lines[0];
        if (l && spend(w, 'crossings')) l.crossings++;
      },
      deleteLine: () => {
        const l = w.lines.pop();
        if (l) {
          refund(w, 'crossings', l.crossings);
          refund(w, 'lines');
        }
      },
      addTrain: () => {
        if (spend(w, 'locos'))
          w.trains.push({
            id: next++,
            line: null,
            dist: 0,
            dir: 1,
            speed: 0,
            dwell: 0,
            cars: 0,
            riders: [],
            prev: { x: 0, y: 0 },
          });
      },
      addCar: () => {
        const t = w.trains[0];
        if (t && spend(w, 'cars')) t.cars++;
      },
      removeCar: () => {
        const t = w.trains[0];
        if (t && t.cars > 0) {
          t.cars--;
          refund(w, 'cars');
        }
      },
      removeTrain: () => {
        const t = w.trains.pop();
        if (t) {
          refund(w, 'cars', t.cars);
          refund(w, 'locos');
        }
      },
      placeInterchange: () => {
        if (spend(w, 'interchanges'))
          w.stations.push({
            id: next++,
            pos: { x: 0, y: 0 },
            symbol: 'res',
            bornTick: 0,
            waiting: [],
            interchange: true,
            crowd: 0,
            nextSpawnTick: 0,
          });
      },
      grant: () =>
        grant(
          w,
          pick(r, ['lines', 'locos', 'cars', 'crossings', 'interchanges'] as ResourceKind[]),
          int(r, 1, 2),
        ),
    };
    const names = Object.keys(ops);
    for (let i = 0; i < 2000; i++) {
      ops[pick(r, names)]!();
      expect(inventoryInvariant(w), `after operation ${i}`).toEqual([]);
    }
    expect(w.lines.length + w.trains.length).toBeGreaterThan(0); // the run actually exercised something
  });
});
