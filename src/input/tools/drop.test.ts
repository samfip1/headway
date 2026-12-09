// Where a carried thing lands (INPUT-005). The controller around it needs a page; e2e/dock-drag.spec.ts drives it.
import { describe, expect, test } from 'vitest';
import { fixtureCity, makeWorld } from '@/sim/testing';
import { aim } from './drop';

/** Two lines, A ─ B and C ─ D, one train each, standing at A and at C; and a station E on no line. */
function setup(stock = { locos: 1, cars: 1, interchanges: 1 }) {
  const w = makeWorld({
    city: { ...fixtureCity(), start: { lines: 3, locos: 2, cars: 0, crossings: 0, interchanges: 0 } },
    stations: [
      ['res', 100, 100],
      ['off', 300, 100],
      ['ret', 100, 300],
      ['off', 300, 300],
      ['res', 500, 500],
    ],
    lines: [
      [0, 1],
      [2, 3],
    ],
  });
  Object.assign(w.inv, stock);
  const [a, b, c, , e] = w.stations.map((s) => s.id) as [number, number, number, number, number];
  const [l1, l2] = w.lines.map((l) => l.id) as [number, number];
  return { w, a, b, c, e, l1, l2, train: w.trains[0]!.id };
}
const R = 22;

describe('aim', () => {
  test('a locomotive goes onto a line, entering at the stop nearer the pointer', () => {
    const { w, a, b, l1 } = setup();
    expect(aim(w, { kind: 'locos' }, { x: 140, y: 105 }, R)).toEqual({
      cmd: { t: 'train.add', line: l1, near: a },
      at: { x: 100, y: 100 },
      why: null,
    });
    expect(aim(w, { kind: 'locos' }, { x: 260, y: 100 }, R)?.cmd).toEqual({
      t: 'train.add',
      line: l1,
      near: b,
    });
  });

  test('only what the carried thing goes onto counts: a station on no line, or empty map, is no target', () => {
    const { w } = setup();
    expect(aim(w, { kind: 'locos' }, { x: 500, y: 500 }, R)).toBeNull();
    expect(aim(w, { kind: 'cars' }, { x: 200, y: 200 }, R)).toBeNull();
    expect(aim(w, { kind: 'interchanges' }, { x: 200, y: 100 }, R)).toBeNull(); // a line, but no station
  });

  test('a carriage goes onto a train, even one standing at a stop', () => {
    const { w, train } = setup();
    expect(aim(w, { kind: 'cars' }, { x: 105, y: 100 }, R)).toEqual({
      cmd: { t: 'car.add', train },
      at: { x: 100, y: 100 },
      why: null,
    });
  });

  test('an interchange goes onto a station, but not twice', () => {
    const { w, e } = setup();
    expect(aim(w, { kind: 'interchanges' }, { x: 510, y: 500 }, R)).toMatchObject({
      cmd: { t: 'interchange.place', station: e },
      why: null,
    });
    w.stations.find((s) => s.id === e)!.interchange = true;
    expect(aim(w, { kind: 'interchanges' }, { x: 510, y: 500 }, R)?.why).toBe('Already an interchange');
  });

  test('with none left, every target says so', () => {
    const { w } = setup({ locos: 0, cars: 0, interchanges: 0 });
    expect(aim(w, { kind: 'locos' }, { x: 200, y: 100 }, R)?.why).toBe('No locomotives left');
    expect(aim(w, { kind: 'cars' }, { x: 100, y: 100 }, R)?.why).toBe('No carriages left');
    expect(aim(w, { kind: 'interchanges' }, { x: 500, y: 500 }, R)?.why).toBe('No interchanges left');
  });

  test('a carriage onto a bullet train says it takes none', () => {
    const { w } = setup();
    w.trains[0]!.kind = 'bullet';
    expect(aim(w, { kind: 'cars' }, { x: 100, y: 100 }, R)?.why).toBe('Bullet trains take no carriages');
  });

  test('a train goes onto another line, not the one it runs on', () => {
    const { w, c, l1, l2, train } = setup();
    expect(aim(w, { kind: 'train', id: train }, { x: 120, y: 300 }, R)).toEqual({
      cmd: { t: 'train.move', train, line: l2, near: c },
      at: { x: 100, y: 300 },
      why: null,
    });
    expect(aim(w, { kind: 'train', id: train }, { x: 200, y: 100 }, R)).toMatchObject({
      cmd: { line: l1 },
      why: 'Already runs on this line',
    });
    expect(aim(w, { kind: 'train', id: 999 }, { x: 120, y: 300 }, R)).toBeNull(); // gone to the depot
  });
});
