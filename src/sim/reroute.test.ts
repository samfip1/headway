import { describe, expect, test } from 'vitest';
import { TICK_HZ } from '@/content/balance';
import { cycleSeconds } from './boarding';
import { NEVER, secondsToTicks } from './clock';
import { applyCommand } from './commands';
import { transferStations } from './network';
import { int, pick, seedStreams } from './rng';
import { bestAt } from './routing';
import { step } from './step';
import { demandEvery, makeWorld, run, until } from './testing';
import type { Command, Passenger, SimEvent, Symbol, Train, World } from './types';

const rules = { upgrades: 'none' as const, gameOver: false };
let nextPax = 40_000;
const pax = (dest: Symbol, boardTick?: number): Passenger => ({
  id: nextPax++,
  dest,
  origin: 1,
  bornTick: 0,
  ...(boardTick === undefined ? {} : { boardTick }),
});
const at = (w: World, id: number) => w.stations.find((s) => s.id === id)!;
const edit = (w: World, cmd: Command) => {
  const ev: SimEvent[] = [];
  applyCommand(w, cmd, ev);
  expect(ev.filter((e) => e.e === 'rejected')).toEqual([]);
};
/** Where passenger `p` is: 'train', a station id, or 'gone' (delivered). */
const whereIs = (w: World, p: Passenger) =>
  w.trains.some((t) => t.riders.includes(p))
    ? 'train'
    : (w.stations.find((s) => s.waiting.includes(p))?.id ?? 'gone');
/** Run until `p` is delivered, recording every place it was. */
function journey(w: World, p: Passenger, maxTicks: number): (string | number)[] {
  const seen = [whereIs(w, p)];
  for (let i = 0; i < maxTicks && seen.at(-1) !== 'gone'; i++) {
    step(w, [], []);
    if (whereIs(w, p) !== seen.at(-1)) seen.push(whereIs(w, p));
  }
  return seen;
}
// A row of stations, 150 apart: 1 res, 2 off, 3 off, 4 ret, 5 uni (and 6 hos below 3).
const city = (lines: number[][]) =>
  makeWorld({
    rules,
    city: { ...makeWorld().city, start: { lines: 3, locos: 3, cars: 0, crossings: 9, interchanges: 0 } },
    stations: [
      ['res', 60, 100],
      ['off', 180, 100],
      ['off', 300, 100],
      ['ret', 420, 100],
      ['uni', 540, 100],
      ['hos', 300, 300],
    ],
    lines,
  });

describe('edge cases (FR-PAX-04)', () => {
  test('a loop rider whose direction became the long way round rides on and arrives', () => {
    const w = city([[0, 1, 2, 3, 5]]); // 1 → 2 → 3 → 4 → 6
    const t = w.trains[0]!;
    until(w, () => t.dwell > 0 && t.dist > 0, 20 * TICK_HZ); // at 2, heading on
    const p = pax('hos');
    t.riders.push(p);
    edit(w, { t: 'line.extend', line: w.lines[0]!.id, end: 'tail', stop: 1 }); // now a loop: 6 is 2 stops back
    expect(journey(w, p, 60 * TICK_HZ)).toEqual(['train', 'gone']);
  });

  test('a rider whose destination becomes unreachable stays aboard, and arrives once it is back', () => {
    const w = city([[0, 1, 2, 3]]);
    const t = w.trains[0]!;
    const p = pax('ret');
    t.riders.push(p);
    const line = w.lines[0]!.id;
    edit(w, { t: 'line.truncate', line, end: 'tail' }); // 4 (the only ret) leaves the line
    run(w, 40 * TICK_HZ); // shuttling with no route anywhere
    expect(whereIs(w, p)).toBe('train');
    edit(w, { t: 'line.extend', line, end: 'tail', stop: 4 });
    expect(journey(w, p, 60 * TICK_HZ)).toEqual(['train', 'gone']);
  });

  test('a line deleted with riders aboard: they get off at the next stop and finish on another line', () => {
    const w = city([
      [0, 1, 2],
      [2, 5],
    ]); // a: 1 → 2 → 3; b: 3 → 6
    const a = w.trains.find((t) => t.line === w.lines[0]!.id)!;
    until(w, () => a.dwell === 0 && a.speed > 0, 20 * TICK_HZ); // leaving 1 for 2
    const p = pax('hos');
    a.riders.push(p);
    edit(w, { t: 'line.delete', line: w.lines[0]!.id });
    const trip = journey(w, p, 120 * TICK_HZ);
    expect(trip.slice(0, 2)).toEqual(['train', 2]); // off at 2, where the train was heading
    expect(trip.at(-1)).toBe(2); // and stuck there: no line serves 2 any more, so no route, but not lost
    edit(w, { t: 'line.create', stops: [2, 3] });
    expect(journey(w, p, 120 * TICK_HZ).at(-1)).toBe('gone');
  });

  test('passengers at a station their line no longer serves wait there, then board when it is back', () => {
    const w = city([[0, 1, 2, 3]]);
    const waiting = [pax('ret'), pax('res')];
    at(w, 2).waiting.push(...waiting);
    edit(w, { t: 'line.removeStop', line: w.lines[0]!.id, stop: 2 });
    run(w, 30 * TICK_HZ);
    expect(at(w, 2).waiting).toEqual(waiting);
    edit(w, { t: 'line.insert', line: w.lines[0]!.id, after: 0, stop: 2 });
    for (const p of waiting) expect(journey(w, p, 120 * TICK_HZ).at(-1)).toBe('gone');
  });

  test('anti-ping-pong: aboard over 2 cycles with no way forward, a rider gets off where lines meet', () => {
    const w = city([
      [0, 1, 2],
      [2, 5],
    ]);
    const a = w.trains.find((t) => t.line === w.lines[0]!.id)!;
    const p = pax('air', 0); // no airport: no route, ever
    a.riders.push(p);
    const cycle = secondsToTicks(cycleSeconds(w, w.lines[0]!));
    const ev: SimEvent[] = [];
    for (let i = 0; i < 4 * cycle && whereIs(w, p) === 'train'; i++) step(w, [], ev);
    expect(whereIs(w, p)).toBe(3); // the station where a and b meet
    expect(w.tick).toBeGreaterThan(2 * cycle);
    expect(w.tick).toBeLessThan(3 * cycle + TICK_HZ);
  });
});

test('cycleSeconds matches a real empty train going round, within 3 %', () => {
  for (const loop of [false, true]) {
    const w = city([[0, 1, 2, 5]]);
    if (loop) edit(w, { t: 'line.extend', line: w.lines[0]!.id, end: 'tail', stop: 1 });
    const t = w.trains[0]!;
    const times: number[] = [];
    for (let i = 0; i < 120 * TICK_HZ && times.length < 3; i++)
      for (const e of run(w, 1))
        if (e.e === 'trainArrived' && e.train === t.id && e.station === 3) times.push(w.tick);
    const measured = times[2]! - times[loop ? 1 : 0]!; // open: every other visit to 3 is a full cycle
    const estimate = secondsToTicks(cycleSeconds(w, w.lines[0]!));
    expect(Math.abs(estimate / measured - 1)).toBeLessThan(0.03);
  }
});

// ROUTE-004 acceptance: in random networks rewired at random and then left alone, no rider stays aboard past
// 2 cycles plus the ride to a station where lines meet, unless its line meets none and it has nowhere to go.
test('fuzz: 20 rewired networks, then 3 still minutes: no ping-pong past 2 cycles', () => {
  let checked = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const r = seedStreams(100 + seed).map;
    const w = makeWorld({
      rules: { ...rules, ...demandEvery(8) },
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
    for (let tick = 0; tick < 1800; tick++) {
      const ids = w.stations.map((s) => s.id);
      const l = w.lines.length ? pick(r, w.lines).id : 1;
      const cmd: Command = pick<Command>(r, [
        { t: 'line.create', stops: [pick(r, ids), pick(r, ids)] },
        { t: 'line.extend', line: l, end: 'tail', stop: pick(r, ids) },
        { t: 'line.removeStop', line: l, stop: pick(r, ids) },
        { t: 'train.add', line: l, near: pick(r, ids) },
        { t: 'line.delete', line: l },
      ]);
      step(w, tick % 6 ? [] : [cmd], []);
    }
    for (let tick = 0; tick < 3 * 60 * TICK_HZ; tick++) {
      step(w, [], []);
      for (const t of w.trains as Train[]) {
        const line = w.lines.find((l) => l.id === t.line);
        if (!line || t.detour) continue;
        const limit = 3 * secondsToTicks(cycleSeconds(w, line)) + TICK_HZ;
        const meets = line.stops.some((s) => transferStations(w).includes(s));
        for (const p of t.riders) {
          checked++;
          if (w.tick - p.boardTick! <= limit) continue;
          expect(meets).toBe(false);
          expect(line.stops.some((s) => bestAt(w, s, p.dest) < Infinity && at(w, s).symbol !== p.dest)).toBe(
            false,
          );
        }
      }
    }
  }
  expect(checked).toBeGreaterThan(100_000); // rider-ticks observed
}, 60_000);
