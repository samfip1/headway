import { describe, expect, test } from 'vitest';
import { CAR_CAPACITY, LOCO_CAPACITY, TICK_HZ } from '@/content/balance';
import { trainCapacity } from './boarding';
import { applyCommand } from './commands';
import { inventoryInvariant } from './inventory';
import { legsFor } from './line-geometry';
import { makeWorld, until } from './testing';
import type { Command, Passenger, SimEvent, Symbol, World } from './types';

let nextPax = 60_000;
const pax = (dest: Symbol): Passenger => ({ id: nextPax++, dest, origin: 1, bornTick: 0 });
const at = (w: World, id: number) => w.stations.find((s) => s.id === id)!;
// a: 1 res – 2 off – 3 ret; b: 4 uni – 5 hos. Two cars in stock.
function world(): World {
  return makeWorld({
    rules: { upgrades: 'none', gameOver: false },
    city: { ...makeWorld().city, start: { lines: 3, locos: 3, cars: 2, crossings: 9, interchanges: 0 } },
    stations: [
      ['res', 100, 100],
      ['off', 300, 100],
      ['ret', 500, 100],
      ['uni', 100, 400],
      ['hos', 500, 400],
    ],
    lines: [
      [0, 1, 2],
      [3, 4],
    ],
  });
}
/** Apply one command; returns its rejection reason, if any, and checks the inventory stays whole. */
function send(w: World, cmd: Command): string | undefined {
  const ev: SimEvent[] = [];
  applyCommand(w, cmd, ev);
  expect(inventoryInvariant(w)).toEqual([]);
  return ev.find((e) => e.e === 'rejected')?.reason;
}

describe('carriages', () => {
  test('attach while stock lasts, each adding seats; then noCar', () => {
    const w = world();
    const t = w.trains[0]!;
    expect(send(w, { t: 'car.add', train: t.id })).toBeUndefined();
    expect(send(w, { t: 'car.add', train: t.id })).toBeUndefined();
    expect(trainCapacity(t)).toBe(LOCO_CAPACITY + 2 * CAR_CAPACITY);
    expect(w.inv.cars).toBe(0);
    expect(send(w, { t: 'car.add', train: t.id })).toBe('noCar');
  });

  test('detach refunds a carriage, unless there is none or the riders would not fit', () => {
    const w = world();
    const t = w.trains[0]!;
    expect(send(w, { t: 'car.remove', train: t.id })).toBe('notAllowed');
    send(w, { t: 'car.add', train: t.id });
    t.riders = Array.from({ length: LOCO_CAPACITY + 1 }, () => pax('ret'));
    expect(send(w, { t: 'car.remove', train: t.id })).toBe('tooFull');
    expect(t.cars).toBe(1);
    t.riders.pop(); // exactly a locomotive's worth: fits
    expect(send(w, { t: 'car.remove', train: t.id })).toBeUndefined();
    expect([t.cars, w.inv.cars]).toEqual([0, 2]);
  });
});

describe('remove and move happen at the next stop, after the riders get off', () => {
  test('train.remove: everyone off at the next stop, then back to the depot with its carriages', () => {
    const w = world();
    const t = w.trains[0]!;
    send(w, { t: 'car.add', train: t.id });
    t.riders.push(pax('off'), pax('ret'));
    expect(send(w, { t: 'train.remove', train: t.id })).toBeUndefined();
    expect(w.trains).toContain(t); // not yet
    const { events } = until(w, () => !w.trains.includes(t), 30 * TICK_HZ);
    expect(events).toContainEqual(expect.objectContaining({ e: 'delivered', station: 2, n: 1 }));
    expect(at(w, 2).waiting.map((p) => p.dest)).toEqual(['ret']);
    expect([w.inv.locos, w.inv.cars]).toEqual([2, 2]); // 3 owned, 1 still on line b
    expect(inventoryInvariant(w)).toEqual([]);
  });

  test('train.move: everyone off at the next stop, then onto the new line near the station named, carriages kept', () => {
    const w = world();
    const t = w.trains[0]!;
    const b = w.lines[1]!.id;
    send(w, { t: 'car.add', train: t.id });
    t.riders.push(pax('ret'));
    expect(send(w, { t: 'train.move', train: t.id, line: w.lines[0]!.id, near: 5 })).toBe('notAllowed'); // same line
    expect(send(w, { t: 'train.move', train: t.id, line: b, near: 5 })).toBeUndefined();
    until(w, () => t.line === b, 30 * TICK_HZ);
    expect(at(w, 2).waiting.map((p) => p.dest)).toEqual(['ret']);
    expect(t.riders).toEqual([]);
    expect(t.cars).toBe(1);
    expect(w.lines[1]!.stops[legsFor(w, b)!.stopAt.indexOf(t.dist)]).toBe(5);
    expect(t.pending).toBeUndefined();
  });

  test('a move whose new line is deleted first is dropped: the train carries on where it is', () => {
    const w = world();
    const t = w.trains[0]!;
    const a = w.lines[0]!.id;
    send(w, { t: 'train.move', train: t.id, line: w.lines[1]!.id, near: 4 });
    send(w, { t: 'line.delete', line: w.lines[1]!.id });
    const { events } = until(w, () => !t.pending, 30 * TICK_HZ);
    expect(events).toContainEqual(expect.objectContaining({ e: 'trainArrived', train: t.id, station: 2 }));
    expect(t.line).toBe(a);
  });

  test('a shunting train acts when its shunt ends', () => {
    const w = world();
    const t = w.trains[0]!;
    until(w, () => t.dwell === 0 && t.speed > 0, 10 * TICK_HZ); // heading for 2
    send(w, { t: 'line.removeStop', line: w.lines[0]!.id, stop: 2 });
    until(w, () => t.line === null, 10 * TICK_HZ);
    send(w, { t: 'train.remove', train: t.id });
    until(w, () => !w.trains.includes(t), 5 * TICK_HZ);
    expect(inventoryInvariant(w)).toEqual([]);
  });
});

describe('bullet trains (TRAIN-006)', () => {
  test('a bullet takes a carriage to run, has no carriages of its own, and hands it back', () => {
    const w = world();
    const t = w.trains[0]!;
    send(w, { t: 'car.add', train: t.id });
    send(w, { t: 'car.add', train: t.id }); // two of its own, none in the dock
    expect(send(w, { t: 'train.kind', train: t.id, kind: 'standard' })).toBe('notAllowed'); // already
    expect(send(w, { t: 'train.kind', train: t.id, kind: 'bullet' })).toBeUndefined();
    expect([t.kind, t.cars, w.inv.cars, trainCapacity(t)]).toEqual(['bullet', 0, 1, LOCO_CAPACITY]); // one kept
    expect(send(w, { t: 'car.add', train: t.id })).toBe('notAllowed');
    const other = w.trains[1]!;
    send(w, { t: 'car.add', train: other.id }); // the dock is empty again
    expect(send(w, { t: 'train.kind', train: other.id, kind: 'bullet' })).toBeUndefined(); // its own one
    expect(send(w, { t: 'train.kind', train: t.id, kind: 'standard' })).toBeUndefined();
    expect([t.kind, w.inv.cars]).toEqual([undefined, 1]);
    send(w, { t: 'car.add', train: t.id });
    send(w, { t: 'car.remove', train: t.id });
    expect(send(w, { t: 'train.kind', train: t.id, kind: 'bullet' })).toBeUndefined(); // from the dock
    expect(w.inv.cars).toBe(0);
    send(w, { t: 'train.kind', train: t.id, kind: 'standard' });
    expect(send(w, { t: 'train.kind', train: w.trains[0]!.id, kind: 'bullet' })).toBeUndefined();
  });

  test('refused with no carriage to spare, or more riders than its seats', () => {
    const w = world();
    const t = w.trains[0]!;
    send(w, { t: 'car.add', train: w.trains[1]!.id });
    send(w, { t: 'car.add', train: w.trains[1]!.id });
    expect(send(w, { t: 'train.kind', train: t.id, kind: 'bullet' })).toBe('noCar');
    send(w, { t: 'car.remove', train: w.trains[1]!.id });
    t.riders = Array.from({ length: LOCO_CAPACITY + 1 }, () => pax('ret'));
    expect(send(w, { t: 'train.kind', train: t.id, kind: 'bullet' })).toBe('tooFull');
    expect(t.kind).toBeUndefined();
  });

  test('it gets there sooner, keeps its kind on another line, and its carriage comes back at the depot', () => {
    const run = (bullet: boolean) => {
      const w = world();
      const t = w.trains[0]!;
      if (bullet) send(w, { t: 'train.kind', train: t.id, kind: 'bullet' });
      return [w, t, until(w, () => t.speed === 0 && t.dist > 0, 30 * TICK_HZ).ticks] as const; // at the next stop
    };
    const [, , slow] = run(false);
    const [w, t, fast] = run(true);
    expect(fast).toBeLessThan(slow * 0.8); // the start's dwell is the same for both
    send(w, { t: 'train.move', train: t.id, line: w.lines[1]!.id, near: 4 });
    until(w, () => t.line === w.lines[1]!.id, 30 * TICK_HZ);
    expect(t.kind).toBe('bullet');
    send(w, { t: 'train.remove', train: t.id });
    until(w, () => !w.trains.includes(t), 30 * TICK_HZ);
    expect([w.inv.locos, w.inv.cars]).toEqual([2, 2]);
    expect(inventoryInvariant(w)).toEqual([]);
  });
});
