import { expect, test } from 'vitest';
import { SYMBOLS } from '@/sim/city';
import { routingFor } from '@/sim/routing';
import { makeWorld } from '@/sim/testing';
import type { Symbol } from '@/sim/types';
import { flowPath, routeStates } from './paths';
import { NSYM } from './sampler';

// 1 res ─ 2 off ─ 3 res   (line A)      3 res ─ 4 ret   (line B)      5 hos is on no line
const world = () =>
  makeWorld({
    stations: [
      ['res', 100, 100],
      ['off', 300, 100],
      ['res', 500, 100],
      ['ret', 500, 300],
      ['hos', 100, 300],
    ],
    lines: [
      [0, 1, 2],
      [2, 3],
    ],
  });
const k = (s: Symbol) => SYMBOLS.indexOf(s);

test('the route follows falling cost, changes line once, and ends at the destination symbol', () => {
  const w = world();
  const r = routingFor(w);
  const states = routeStates(r, 0, k('ret'))!;
  const costs = states.map((s) => r.cost[k('ret') * r.next.length + s]!);
  for (let n = 1; n < costs.length; n++) expect(costs[n]).toBeLessThan(costs[n - 1]!);
  expect(costs.at(-1)).toBe(0);
  const station = (s: number) => w.stations[(s / r.perStation) | 0]!;
  expect(station(states.at(-1)!).symbol).toBe('ret');
  expect(states.map((s) => station(s).id)).toEqual([1, 2, 3, 3, 4].map((i) => w.stations[i - 1]!.id));
  expect(routeStates(r, 0, k('hos'))).toBeNull(); // nothing serves the hospital
});

test('the drawn path runs along the track from the origin to the destination', () => {
  const w = world();
  const [a, , , d] = w.stations;
  const path = flowPath(w, a!.id * NSYM + k('ret'))!;
  const n = path.pts.length;
  expect(Math.hypot(path.pts[0]! - a!.pos.x, path.pts[1]! - a!.pos.y)).toBeLessThan(10);
  expect(Math.hypot(path.pts[n - 2]! - d!.pos.x, path.pts[n - 1]! - d!.pos.y)).toBeLessThan(10);
  expect(path.cum.at(-1)).toBeGreaterThanOrEqual(600); // 400 along, 200 down: never shorter than the track
  expect(flowPath(w, a!.id * NSYM + k('ret'))).toBe(path); // cached
  expect(flowPath(w, a!.id * NSYM + k('hos'))).toBeNull();
  w.netVersion++;
  expect(flowPath(w, a!.id * NSYM + k('ret'))).not.toBe(path); // a network change routes it again
});
