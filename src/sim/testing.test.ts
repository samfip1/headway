import { describe, expect, test } from 'vitest';
import { hashWorld } from './hash';
import { inventoryInvariant } from './inventory';
import { checkInvariants } from './invariants';
import { lineInvariant } from './lines';
import { fixtureCity, makeWorld, passengerCount, run, STRESS, stressWorld, until } from './testing';

describe('makeWorld', () => {
  test('assigns ids in order, keeps positions, and creates lines through the real command', () => {
    const w = makeWorld({
      stations: [
        ['res', 0, 0],
        ['off', 200, 0],
        ['ret', 200, 100],
      ],
      lines: [[0, 1, 2]],
    });
    expect(w.stations.map((s) => [s.id, s.symbol, s.pos.x, s.pos.y])).toEqual([
      [1, 'res', 0, 0],
      [2, 'off', 200, 0],
      [3, 'ret', 200, 100],
    ]);
    expect(w.lines).toEqual([{ id: 4, slot: 0, stops: [1, 2, 3], loop: false, crossings: 0 }]);
    expect(w.inv.lines).toBe(2);
    expect([...lineInvariant(w), ...inventoryInvariant(w)]).toEqual([]);
  });

  test('spawning is off unless asked for', () => {
    expect(makeWorld({ stations: [['res', 0, 0]] }).stations[0]!.nextSpawnTick).toBe(Number.MAX_SAFE_INTEGER);
    expect(makeWorld({ stations: [['res', 0, 0]], spawn: true }).stations[0]!.nextSpawnTick).toBe(0);
  });

  test('a broken setup throws instead of building a half-made world', () => {
    const s: ['res', number, number][] = [
      ['res', 0, 0],
      ['res', 100, 0],
    ];
    expect(() => makeWorld({ stations: s, lines: [[0, 5]] })).toThrow(/station index 5/);
    expect(() =>
      makeWorld({
        stations: s,
        lines: [
          [0, 1],
          [0, 1],
          [0, 1],
          [0, 1],
        ],
      }),
    ).toThrow(/noLineSlot/);
  });

  test('rules merge over the test defaults', () => {
    const w = makeWorld({ rules: { unlimited: true, demandScale: 0.5 } });
    expect(w.rules).toMatchObject({ unlimited: true, demandScale: 0.5, gameOver: true });
  });
});

describe('run and until', () => {
  test('run advances exactly n ticks and applies scripted commands on their tick', () => {
    const w = makeWorld({
      stations: [
        ['res', 0, 0],
        ['off', 200, 0],
      ],
      lines: [[0, 1]],
    });
    const ev = run(w, 30, { 10: [{ t: 'line.delete', line: 3 }] });
    expect(w.tick).toBe(30);
    expect(ev.filter((e) => e.e === 'netChanged')).toEqual([
      { tick: 10, e: 'netChanged', cause: 'line.delete' },
    ]);
  });

  test('until stops as soon as the condition holds, and throws when it never does', () => {
    const w = makeWorld();
    expect(until(w, (x) => x.tick >= 45, 100).ticks).toBe(45);
    expect(() => until(w, () => false, 10)).toThrow(/within 10 ticks/);
  });
});

test('fixtureCity is 1000×600 with one river inside its bounds', () => {
  const c = fixtureCity();
  expect(c.bounds).toEqual({ w: 1000, h: 600 });
  expect(c.water).toHaveLength(1);
  expect(c.water[0]!.every((p) => p.x >= 0 && p.x <= 1000 && p.y >= 0 && p.y <= 600)).toBe(true);
});

test('stressWorld is the reference scenario: 60 stations on 7 lines, 28 trains, 600 passengers, the same every time', () => {
  const w = stressWorld();
  expect(w.stations).toHaveLength(STRESS.stations);
  expect(w.lines).toHaveLength(STRESS.lines);
  expect(w.trains).toHaveLength(STRESS.lines * STRESS.trainsPerLine);
  expect(passengerCount(w)).toBeGreaterThanOrEqual(STRESS.passengers); // a tick can bring several at once
  for (const s of w.stations) expect(w.lines.filter((l) => l.stops.includes(s.id))).toHaveLength(2);
  expect(checkInvariants(w)).toEqual([]);
  expect(hashWorld(stressWorld())).toBe(hashWorld(w));
});
