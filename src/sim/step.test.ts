import { beforeEach, describe, expect, test } from 'vitest';
import { applyCommand } from './commands';
import { PIPELINE, step } from './step';
import { makeWorld } from './testing';
import type { Command, SimEvent, World } from './types';

// A world with stations 1 and 2, line 3 and train 4.
function world(): World {
  const w = makeWorld({
    stations: [
      ['res', 100, 0],
      ['res', 200, 0],
    ],
    lines: [[0, 1]],
    rules: { editableMap: true },
  });
  w.trains.push({
    id: w.nextId++,
    line: 3,
    dist: 0,
    dir: 1,
    speed: 0,
    dwell: 0,
    cars: 0,
    riders: [],
    prev: { x: 100, y: 0 },
  });
  return w;
}

// One valid sample per command type: a new command type without a sample is a compile error here.
const valid: { [T in Command['t']]: Extract<Command, { t: T }> } = {
  'line.create': { t: 'line.create', stops: [1, 2] },
  'line.extend': { t: 'line.extend', line: 3, end: 'tail', stop: 1 },
  'line.insert': { t: 'line.insert', line: 3, after: 0, stop: 2 },
  'line.removeStop': { t: 'line.removeStop', line: 3, stop: 2 },
  'line.truncate': { t: 'line.truncate', line: 3, end: 'head' },
  'line.delete': { t: 'line.delete', line: 3 },
  'line.replaceStops': { t: 'line.replaceStops', line: 3, stops: [2, 1], loop: false },
  'train.add': { t: 'train.add', line: 3, near: 1 },
  'train.move': { t: 'train.move', train: 4, line: 3, near: 2 },
  'train.remove': { t: 'train.remove', train: 4 },
  'train.kind': { t: 'train.kind', train: 4, kind: 'bullet' },
  'car.add': { t: 'car.add', train: 4 },
  'car.remove': { t: 'car.remove', train: 4 },
  'interchange.place': { t: 'interchange.place', station: 1 },
  'interchange.remove': { t: 'interchange.remove', station: 1 },
  'upgrade.choose': { t: 'upgrade.choose', pick: 0 },
  'zen.station': { t: 'zen.station', op: 'move', id: 1, pos: { x: 5, y: 5 } },
  'zen.demand': { t: 'zen.demand', scale: 2 },
  'run.end': { t: 'run.end' },
};

let w: World;
let ev: SimEvent[];
beforeEach(() => {
  w = world();
  ev = [];
});

describe('step', () => {
  test('the pipeline runs the tech spec §6 systems in order', () => {
    expect(PIPELINE.map((s) => s.name)).toEqual([
      'advanceClock',
      'spawnStations',
      'spawnPassengers',
      'advanceTrains',
      'ridershipOffer',
      'updateCrowding',
      'checkGameOver',
      'updateStats',
    ]);
  });

  test('applies commands before the systems, then advances the tick exactly once', () => {
    step(w, [{ t: 'line.delete', line: 999 }], ev);
    expect(w.tick).toBe(1);
    expect(ev).toEqual([{ tick: 0, e: 'rejected', cmd: 'line.delete', reason: 'unknownId' }]); // seen at tick 0: before advanceClock
  });

  test('while awaiting an upgrade, applies commands but leaves the tick alone', () => {
    w.status = 'awaitingUpgrade';
    step(w, [{ t: 'train.remove', train: 999 }], ev);
    expect(w.tick).toBe(0);
    expect(ev).toHaveLength(1);
  });

  test('once over, does nothing at all: no commands, no systems, no tick (PROG-006)', () => {
    w.status = 'over';
    const before = JSON.stringify(w);
    step(
      w,
      [
        { t: 'line.delete', line: 3 },
        { t: 'train.remove', train: 999 },
      ],
      ev,
    );
    expect(JSON.stringify(w)).toBe(before);
    expect(ev).toEqual([]);
  });

  test('events go into the caller-owned array', () => {
    const mine: SimEvent[] = [{ tick: 0, e: 'stationSpawned', station: 1 }];
    step(w, [{ t: 'car.add', train: 999 }], mine);
    expect(mine).toHaveLength(2);
  });
});

describe('applyCommand', () => {
  test('applied directly (while paused) it never changes the tick', () => {
    for (const cmd of Object.values(valid)) applyCommand(w, cmd, ev);
    expect(w.tick).toBe(0);
  });

  test('every command type is handled without throwing, and valid ids pass validation', () => {
    for (const cmd of Object.values(valid)) {
      expect(() => applyCommand(world(), cmd, ev)).not.toThrow(); // fresh world: line.delete must not affect the next sample
    }
    expect(ev.filter((e) => e.e === 'rejected' && e.reason === 'unknownId')).toEqual([]);
  });

  test.each<Command>([
    { t: 'line.create', stops: [1, 999] },
    { t: 'line.extend', line: 999, end: 'head', stop: 1 },
    { t: 'line.extend', line: 3, end: 'head', stop: 999 },
    { t: 'train.add', line: 3, near: 999 },
    { t: 'train.move', train: 999, line: 3, near: 1 },
    { t: 'interchange.place', station: 999 },
    { t: 'zen.station', op: 'remove', id: 999 },
  ])('a command naming a missing entity is rejected with unknownId: %o', (cmd) => {
    applyCommand(w, cmd, ev);
    expect(ev).toEqual([{ tick: 0, e: 'rejected', cmd: cmd.t, reason: 'unknownId' }]);
  });

  test('a command type this version does not know (old replay) is rejected, not thrown', () => {
    for (const t of ['line.teleport', 'toString', '__proto__']) {
      expect(() => applyCommand(w, { t } as unknown as Command, ev)).not.toThrow();
    }
    expect(ev.map((e) => e.e === 'rejected' && e.reason)).toEqual(['notAllowed', 'notAllowed', 'notAllowed']);
  });
});
