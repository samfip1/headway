// Zen (MODE-002): its commands are refused outside it; in it, stations can be added, moved with their lines and
// removed once nothing needs them, passengers follow the slider, interchanges come back, and nothing ends the game.
import { describe, expect, test } from 'vitest';
import { CITIES } from '@/content/cities';
import { TICKS_PER_WEEK } from './clock';
import { applyCommand } from './commands';
import { inWater } from './geometry';
import { lineInvariant } from './lines';
import { standsAt } from './map';
import { MODES, rulesErrors, rulesFor } from './modes';
import { step } from './step';
import type { Command, SimEvent, Vec, World } from './types';
import { lineCrossings } from './validate';
import { createWorld } from './world';

const city = CITIES.verrow!;

/** A world a few seconds in: its opening stations are there. */
function started(mode: 'classic' | 'zen') {
  const w = createWorld(3, city, rulesFor(mode));
  for (let i = 0; i < 60; i++) step(w, [], []);
  return w;
}
function run(w: World, cmd: Command): SimEvent[] {
  const ev: SimEvent[] = [];
  applyCommand(w, cmd, ev);
  return ev;
}
const refused = (ev: SimEvent[]) => ev.find((e) => e.e === 'rejected');
/** The first point on a 20-unit grid that passes `ok`. */
function find(ok: (p: Vec) => boolean): Vec {
  for (let y = 0; y < city.bounds.h; y += 20)
    for (let x = 0; x < city.bounds.w; x += 20) if (ok({ x, y })) return { x, y };
  throw new Error('nowhere');
}

test('the preset is valid rules, and every zen command is refused in Classic', () => {
  expect(rulesErrors(MODES.zen)).toEqual([]);
  const w = started('classic');
  const [a] = w.stations;
  w.stations[0]!.interchange = true;
  for (const cmd of [
    { t: 'zen.station', op: 'add', pos: find((p) => standsAt(w, p)), symbol: 'res' },
    { t: 'zen.station', op: 'move', id: a!.id, pos: { x: 10, y: 10 } },
    { t: 'zen.station', op: 'remove', id: a!.id },
    { t: 'zen.demand', scale: 0 },
    { t: 'interchange.remove', station: a!.id },
  ] as Command[])
    expect(refused(run(w, cmd))).toMatchObject({ cmd: cmd.t, reason: 'notAllowed' });
  expect(w.stations).toHaveLength(3);
});

describe('in Zen', () => {
  test('add: where a station can stand, with its symbol; not in water or on top of another', () => {
    const w = started('zen');
    const free = find((p) => standsAt(w, p));
    const ev = run(w, { t: 'zen.station', op: 'add', pos: free, symbol: 'hos' });
    expect(refused(ev)).toBeUndefined();
    expect(ev.map((e) => e.e)).toEqual(['stationSpawned', 'netChanged']);
    expect(w.stations.at(-1)).toMatchObject({ pos: free, symbol: 'hos' });
    const wet = find((p) => inWater(p, city.water));
    expect(refused(run(w, { t: 'zen.station', op: 'add', pos: wet, symbol: 'res' }))?.reason).toBe('noRoom');
    const near = { x: free.x + 1, y: free.y };
    expect(refused(run(w, { t: 'zen.station', op: 'add', pos: near, symbol: 'res' }))?.reason).toBe('noRoom');
    const nan = { x: NaN, y: 5 };
    expect(refused(run(w, { t: 'zen.station', op: 'add', pos: nan, symbol: 'res' }))?.reason).toBe('noRoom');
  });

  test('move: the station goes, its line follows, and the line holds the crossings its new shape needs', () => {
    const w = started('zen');
    const [a, b] = w.stations;
    run(w, { t: 'line.create', stops: [a!.id, b!.id] });
    for (let i = 0; i < 30; i++) step(w, [], []);
    const version = w.netVersion;
    // Somewhere the line to b would cross more water than it does now
    const was = w.lines[0]!.crossings;
    const across = find((p) => {
      const at = { ...w, stations: w.stations.map((s) => (s.id === a!.id ? { ...s, pos: p } : s)) };
      return standsAt(w, p, a!.id) && lineCrossings(at, [a!.id, b!.id], false) > was;
    });
    expect(refused(run(w, { t: 'zen.station', op: 'move', id: a!.id, pos: across }))).toBeUndefined();
    expect(w.stations[0]!.pos).toEqual(across);
    expect(w.netVersion).toBeGreaterThan(version);
    expect(w.lines[0]!.crossings).toBeGreaterThan(was);
    expect(lineInvariant(w)).toEqual([]);
    for (let i = 0; i < 300; i++) step(w, [], []); // the train carries on along the new shape
    expect(w.trains).toHaveLength(1);
    const wet = find((p) => inWater(p, city.water));
    expect(refused(run(w, { t: 'zen.station', op: 'move', id: a!.id, pos: wet }))?.reason).toBe('noRoom');
  });

  test('remove: not while a line stops there; then it goes, and its waiting passengers give up', () => {
    const w = started('zen');
    const [a, b, c] = w.stations;
    run(w, { t: 'line.create', stops: [a!.id, b!.id] });
    expect(refused(run(w, { t: 'zen.station', op: 'remove', id: a!.id }))?.reason).toBe('inUse');
    c!.waiting.push({ id: 999, dest: 'res', origin: c!.id, bornTick: 0 });
    const lost = w.stats.lost;
    expect(refused(run(w, { t: 'zen.station', op: 'remove', id: c!.id }))).toBeUndefined();
    expect(w.stations.map((s) => s.id)).toEqual([a!.id, b!.id]);
    expect(w.stats.lost).toBe(lost + 1);
    for (let i = 0; i < TICKS_PER_WEEK; i++) step(w, [], []); // nothing looks for it
  });

  test('the passenger slider: 0 stops them, and turning it up brings them back', () => {
    const w = started('zen');
    run(w, { t: 'zen.demand', scale: 0 });
    const born = w.stats.spawned;
    for (let i = 0; i < TICKS_PER_WEEK; i++) step(w, [], []);
    expect(w.stats.spawned).toBe(born);
    expect(w.rules.demandScale).toBe(MODES.zen.demandScale); // the run's rules stay as they started (D-111)
    run(w, { t: 'zen.demand', scale: 2 });
    for (let i = 0; i < 600; i++) step(w, [], []);
    expect(w.stats.spawned).toBeGreaterThan(born);
    expect(refused(run(w, { t: 'zen.demand', scale: 2.5 }))?.reason).toBe('notAllowed');
  });

  test('an interchange can be taken back; with nothing to stop it, the game never ends', () => {
    const w = started('zen');
    const [a] = w.stations;
    run(w, { t: 'interchange.place', station: a!.id });
    expect(refused(run(w, { t: 'interchange.remove', station: a!.id }))).toBeUndefined();
    expect(a!.interchange).toBe(false);
    expect(refused(run(w, { t: 'interchange.remove', station: a!.id }))?.reason).toBe('notAllowed');
    for (let i = 0; i < 12 * TICKS_PER_WEEK; i++) step(w, [], []); // no lines at all, for 12 weeks
    expect(w.status).toBe('running');
    expect(w.offer).toBeNull();
  });
});

test('in Zen, lines stop at the city’s slots: nothing runs out, but there are only so many colours', () => {
  const w = createWorld(3, city, rulesFor('zen'));
  for (let i = 0; i < 4 * TICKS_PER_WEEK; i++) step(w, [], []);
  const [a, b] = w.stations;
  for (let i = 0; i < city.maxLines; i++)
    expect(refused(run(w, { t: 'line.create', stops: [a!.id, b!.id] }))).toBeUndefined();
  expect(refused(run(w, { t: 'line.create', stops: [a!.id, b!.id] }))?.reason).toBe('noLineSlot');
  expect(new Set(w.lines.map((l) => l.slot)).size).toBe(city.maxLines);
});
