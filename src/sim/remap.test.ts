import { describe, expect, test } from 'vitest';
import { CORRIDOR_OFFSET, DT, SHUNT_SECONDS, TICK_HZ, TRAIN_CRUISE_SPEED } from '@/content/balance';
import { applyCommand } from './commands';
import { NEVER } from './clock';
import { dist2 } from './geometry';
import { inventoryInvariant } from './inventory';
import { legsFor } from './line-geometry';
import { lineInvariant } from './lines';
import { int, pick, seedStreams } from './rng';
import { step } from './step';
import { makeWorld, until } from './testing';
import { trainPos } from './trains';
import type { Command, Passenger, SimEvent, Symbol, Train, Vec, World } from './types';

const rules = { upgrades: 'none' as const, gameOver: false };
const at = (w: World, id: number) => w.stations.find((s) => s.id === id)!;
const near = (a: Vec, b: Vec) => Math.sqrt(dist2(a, b));
let nextPax = 30_000;
const pax = (dest: Symbol): Passenger => ({ id: nextPax++, dest, origin: 1, bornTick: 0 });
// 1 res (100,100) – 2 off (300,100) – 3 ret (500,100) – 4 uni (500,300); 5 hos (200,300) is on no line yet
function world(stops = [0, 1, 2, 3]): World {
  return makeWorld({
    rules,
    city: { ...makeWorld().city, start: { lines: 3, locos: 3, cars: 2, crossings: 9, interchanges: 0 } },
    stations: [
      ['res', 100, 100],
      ['off', 300, 100],
      ['ret', 500, 100],
      ['uni', 500, 300],
      ['hos', 200, 300],
    ],
    lines: [stops],
  });
}
const edit = (w: World, cmd: Command) => {
  const ev: SimEvent[] = [];
  applyCommand(w, cmd, ev);
  expect(
    ev.filter((e) => e.e === 'rejected'),
    JSON.stringify(ev),
  ).toEqual([]);
};
/** Run until train `t` is moving and has covered `frac` of the way from its stop to the next. */
function midway(w: World, t: Train, frac = 0.5): void {
  const g = legsFor(w, t.line!)!;
  until(w, () => t.dwell === 0 && t.dist > g.stopAt[1]! * frac, 30 * TICK_HZ);
}

describe('tech spec §7.7, row by row', () => {
  test('segment still on the line: same place, same fraction, new dist', () => {
    const w = world([1, 2, 3]); // 2 → 3 → 4
    const t = w.trains[0]!;
    midway(w, t, 0.4);
    const pos = trainPos(w, t);
    const line = w.lines[0]!.id;
    edit(w, { t: 'line.extend', line, end: 'head', stop: 1 }); // 1 → 2 → 3 → 4: every stop index shifts
    expect(t.detour).toBeUndefined();
    expect(near(trainPos(w, t), pos)).toBeLessThan(1e-6);
    expect(t.dist).toBeGreaterThan(legsFor(w, line)!.stopAt[1]!);
    edit(w, { t: 'line.extend', line, end: 'tail', stop: 5 });
    expect(near(trainPos(w, t), pos)).toBeLessThan(1e-6);
  });

  test('segment gone, target still on the line: finishes along the old track, then carries on', () => {
    const w = world([0, 1, 2]);
    const t = w.trains[0]!;
    t.riders.push(pax('off'));
    midway(w, t);
    const pos = trainPos(w, t);
    edit(w, { t: 'line.insert', line: w.lines[0]!.id, after: 0, stop: 5 }); // 1 → 5 → 2 → 3
    expect(t.detour).toBeDefined();
    expect(t.line).toBe(w.lines[0]!.id);
    expect(near(trainPos(w, t), pos)).toBeLessThan(1e-6);
    const { events } = until(w, () => !t.detour, 10 * TICK_HZ);
    expect(events).toContainEqual(expect.objectContaining({ e: 'trainArrived', station: 2 }));
    expect(events).toContainEqual(expect.objectContaining({ e: 'delivered', station: 2, n: 1 }));
    expect(t.dist).toBe(legsFor(w, t.line!)!.stopAt[2]); // station 2 is stop 2 now
    expect(
      until(w, () => t.dwell === 0 && t.dist > legsFor(w, t.line!)!.stopAt[2]!, 10 * TICK_HZ).ticks,
    ).toBeGreaterThan(0);
  });

  test('target stop removed: everyone alights there, then a shunt back onto the line at the nearest stop', () => {
    const w = world([0, 1, 2, 3]);
    const t = w.trains[0]!;
    const riders = [pax('ret'), pax('uni'), pax('off')];
    t.riders.push(...riders);
    at(w, 2).waiting.push(pax('res'));
    midway(w, t);
    edit(w, { t: 'line.removeStop', line: w.lines[0]!.id, stop: 2 }); // 1 → 3 → 4
    const { events } = until(w, () => t.line === null, 10 * TICK_HZ);
    expect(events).toContainEqual(expect.objectContaining({ e: 'delivered', station: 2, n: 1 }));
    expect(t.riders).toEqual([]);
    expect(at(w, 2).waiting.slice(0, 2)).toEqual([riders[0], riders[1]]); // at the front, in order
    expect(t.rejoin).toBe(w.lines[0]!.id);
    const parked = trainPos(w, t);
    const shunt = until(w, () => t.line !== null, 10 * TICK_HZ).ticks;
    expect(shunt).toBeGreaterThanOrEqual(SHUNT_SECONDS * TICK_HZ - 1);
    expect([1, 3]).toContain(w.lines[0]!.stops[legsFor(w, t.line!)!.stopAt.indexOf(t.dist)]); // 1 and 3 tie
    expect(near(trainPos(w, t), parked)).toBeLessThan(250);
  });

  test('line deleted mid-segment: finishes to the next stop, everyone off, back to the depot with its cars', () => {
    const w = world([0, 1, 2]);
    const t = w.trains[0]!;
    t.cars = 2;
    w.inv.cars -= 2;
    t.riders.push(pax('off'), pax('ret'));
    midway(w, t);
    const before = { ...w.inv };
    edit(w, { t: 'line.delete', line: w.lines[0]!.id });
    const { events } = until(w, () => w.trains.length === 0, 10 * TICK_HZ);
    expect(events).toContainEqual(expect.objectContaining({ e: 'delivered', station: 2, n: 1 }));
    expect(events).toContainEqual(expect.objectContaining({ e: 'alighted', train: t.id, station: 2, n: 1 }));
    expect(at(w, 2).waiting.map((p) => p.dest)).toEqual(['ret']);
    expect(w.inv.locos).toBe(before.locos + 1);
    expect(w.inv.cars).toBe(before.cars + 2);
    expect(inventoryInvariant(w)).toEqual([]);
  });

  test('standing at a stop that leaves the line: riders get off right there', () => {
    const w = world([0, 1, 2]);
    const t = w.trains[0]!; // standing at 1
    t.riders.push(pax('ret'));
    edit(w, { t: 'line.truncate', line: w.lines[0]!.id, end: 'head' }); // 2 → 3
    step(w, [], []);
    expect(at(w, 1).waiting.map((p) => p.dest)).toEqual(['ret']);
    expect(t.line).toBeNull();
  });

  test('a loop keeps a train on its closing pair through an edit elsewhere', () => {
    const w = world([0, 1, 2, 3]);
    const line = w.lines[0]!.id;
    edit(w, { t: 'line.extend', line, end: 'tail', stop: 1 }); // 1 → 2 → 3 → 4 → 1
    const t = w.trains[0]!;
    t.dir = -1; // so it heads 1 → 4 across the closing pair
    until(w, () => t.dwell === 0 && t.speed > 50, 10 * TICK_HZ);
    const pos = trainPos(w, t);
    edit(w, { t: 'line.insert', line, after: 1, stop: 5 }); // between 2 and 3: far from the closing pair
    expect(t.detour).toBeUndefined();
    expect(near(trainPos(w, t), pos)).toBeLessThan(1e-6);
    expect(t.dir).toBe(-1);
  });
});

/** A random line edit naming real ids most of the time. */
function randomEdit(r: ReturnType<typeof seedStreams>['map'], w: World): Command {
  const ids = w.stations.map((s) => s.id);
  const line = w.lines.length ? pick(r, w.lines) : undefined;
  const l = line?.id ?? 1;
  switch (int(r, 0, 7)) {
    case 0:
      return { t: 'line.create', stops: [pick(r, ids), pick(r, ids), pick(r, ids)].slice(0, int(r, 2, 3)) };
    case 1:
      return { t: 'line.extend', line: l, end: int(r, 0, 1) ? 'head' : 'tail', stop: pick(r, ids) };
    case 2:
      return { t: 'line.insert', line: l, after: int(r, 0, 4), stop: pick(r, ids) };
    case 3:
      return { t: 'line.removeStop', line: l, stop: line ? pick(r, line.stops) : 1 };
    case 4:
      return { t: 'line.truncate', line: l, end: int(r, 0, 1) ? 'head' : 'tail' };
    case 5:
      return { t: 'train.add', line: l, near: pick(r, ids) };
    case 6: {
      // what the edit tool sends for a multi-stop drag: the line's stops, some dropped, maybe one added, maybe closed
      const stops = (line?.stops ?? []).filter(() => int(r, 0, 3) > 0);
      if (int(r, 0, 1)) stops.splice(int(r, 0, stops.length), 0, pick(r, ids));
      return { t: 'line.replaceStops', line: l, stops, loop: int(r, 0, 3) === 0 };
    }
    default:
      return { t: 'line.delete', line: l };
  }
}

// TRAIN-004 acceptance: 50 seeds × 2 000 random edits made while trains run (an edit every 3 ticks), with
// passengers spawning. Every tick: no NaN; every train on its line, its detour, or shunting; inventory and
// passengers conserved; and outside edit ticks and shunts, no train moves further than it can in a tick.
test('fuzz: 50 seeds × 2 000 edits under running trains keep every invariant', () => {
  let detours = 0;
  let shunts = 0;
  let retired = 0;
  let worstEdit = 0;
  for (let seed = 1; seed <= 50; seed++) {
    const r = seedStreams(seed).map;
    const w = makeWorld({
      rules,
      spawn: true,
      seed,
      city: { ...makeWorld().city, start: { lines: 4, locos: 6, cars: 0, crossings: 9, interchanges: 0 } },
      stations: Array.from({ length: 9 }, (_, i) => [
        (['res', 'off', 'ret', 'uni'] as const)[i % 4]!,
        60 + (i % 3) * 170 + int(r, 0, 40),
        60 + Math.floor(i / 3) * 170 + int(r, 0, 40),
      ]),
      lines: [
        [0, 1, 2, 5],
        [3, 4, 5, 8],
      ],
    });
    w.nextStationTick = NEVER;
    const seen = new Set<number>();
    for (let tick = 0; tick < 2000 * 3; tick++) {
      const edits = tick % 3 === 0 ? [randomEdit(r, w)] : [];
      const before = new Map(w.trains.map((t) => [t.id, { pos: trainPos(w, t), line: t.line }]));
      const ev: SimEvent[] = [];
      step(w, edits, ev);
      for (const t of w.trains) {
        const p = trainPos(w, t);
        expect(
          Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(t.dist) && Number.isFinite(t.speed),
        ).toBe(true);
        if (t.detour) {
          detours++;
          expect(t.to).toBeDefined();
        } else if (t.line === null) {
          expect(t.dwell).toBeGreaterThan(0);
          shunts++;
        } else {
          const g = legsFor(w, t.line)!;
          expect(g).toBeDefined();
          expect(t.dist).toBeGreaterThanOrEqual(0);
          expect(t.dist).toBeLessThanOrEqual(g.cum[g.cum.length - 1]!);
        }
        expect(t.speed).toBeLessThanOrEqual(TRAIN_CRUISE_SPEED);
        const b = before.get(t.id);
        if (b && b.line !== null && (t.line !== null || t.detour)) {
          if (edits.length) worstEdit = Math.max(worstEdit, near(p, b.pos));
          else expect(near(p, b.pos)).toBeLessThanOrEqual(TRAIN_CRUISE_SPEED * DT + 1e-6);
        }
      }
      retired += [...before.keys()].filter((id) => !w.trains.some((t) => t.id === id)).length;
      expect(inventoryInvariant(w)).toEqual([]);
      expect(lineInvariant(w)).toEqual([]);
      const present = [...w.stations.flatMap((s) => s.waiting), ...w.trains.flatMap((t) => t.riders)];
      for (const p of present) seen.add(p.id);
      expect(present.length + w.stats.delivered).toBe(seen.size); // nobody lost, nobody doubled
      expect(w.stats.spawned).toBe(present.length + w.stats.delivered + w.stats.lost); // PROG-005 identity
    }
  }
  expect(detours).toBeGreaterThan(0);
  expect(shunts).toBeGreaterThan(0);
  expect(retired).toBeGreaterThan(0);
  expect(worstEdit).toBeLessThanOrEqual(2 * CORRIDOR_OFFSET + TRAIN_CRUISE_SPEED * DT);
}, 60_000);

test('the same edit at the same tick gives the same world', () => {
  const play = () => {
    const w = world([0, 1, 2, 3]);
    const r = seedStreams(3).map;
    for (let tick = 0; tick < 3000; tick++) step(w, tick % 7 ? [] : [randomEdit(r, w)], []);
    return JSON.stringify(w);
  };
  expect(play()).toBe(play());
});
