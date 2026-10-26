// Golden scenarios (TEST-002): small networks run end to end through the real step pipeline. Each one checks
// behaviour (counts and order), then pins the whole final world with an inline `hashWorld` value.
//
// Updating a golden hash. Do it only when a change is meant to alter the simulation, such as a balance number or a
// rule:
//   1. Run `UPDATE_GOLDEN=1 npx vitest run src/sim/__scenarios__`. vite.config.ts maps UPDATE_GOLDEN onto Vitest's
//      snapshot update, and only for this run, so name this folder and nothing else is rewritten.
//   2. Check that every behaviour assertion still passes without being edited. If one fails, the change broke
//      behaviour, and a new hash would only hide it.
//   3. In the PR (in docs/decisions.md while there is no repository), list which hashes moved and why.
// A hash that moves when nobody meant to change the simulation means determinism broke: find out why, don't update.
// A normal run never rewrites a hash that differs. CI writes none at all, so a missing hash fails there.
import { expect, test } from 'vitest';
import {
  CROWD_FILL_SECONDS,
  CROWD_WARN_LEVELS,
  DWELL_PER_PASSENGER,
  STATION_CAPACITY,
  TICK_HZ,
} from '@/content/balance';
import { cycleSeconds, trainCapacity } from '@/sim/boarding';
import { secondsToTicks } from '@/sim/clock';
import { applyCommand } from '@/sim/commands';
import { hashWorld } from '@/sim/hash';
import { bestAt } from '@/sim/routing';
import { step } from '@/sim/step';
import { demandEvery, makeWorld, run, until } from '@/sim/testing';
import type { Command, Passenger, SimEvent, Symbol, World } from '@/sim/types';

// No weekly upgrade pause (it would stop the clock) and no game over (scenario 5 overflows on purpose).
const rules = { upgrades: 'none' as const, gameOver: false };
let nextPax = 90_000; // far above any id a scenario's world hands out
const pax = (dest: Symbol, n: number, origin: number): Passenger[] =>
  Array.from({ length: n }, () => ({ id: nextPax++, dest, origin, bornTick: 0 }));
const at = (w: World, id: number) => w.stations.find((s) => s.id === id)!;
const ids = (ps: Passenger[]) => ps.map((p) => p.id);
function edit(w: World, cmd: Command): void {
  const ev: SimEvent[] = [];
  applyCommand(w, cmd, ev);
  expect(ev.filter((e) => e.e === 'rejected')).toEqual([]); // a scenario's edits are all legal
}
/** Who moved, in order, as [event, train or line, station, n]. Arrivals and departures left out. */
const moves = (ev: SimEvent[]): (string | number)[][] =>
  ev.flatMap((e): (string | number)[][] =>
    e.e === 'boarded' || e.e === 'alighted'
      ? [[e.e, e.train, e.station, e.n]]
      : e.e === 'delivered'
        ? [[e.e, e.line, e.station, e.n]]
        : [],
  );

test('1 · one line: a full train every round trip, at the rate the cycle time predicts', () => {
  const w = makeWorld({
    rules,
    stations: [
      ['res', 100, 300],
      ['off', 300, 300],
    ],
    lines: [[0, 1]],
  }); // line 3, train 4
  at(w, 1).waiting.push(...pax('off', 18, 1));
  const ev = run(w, secondsToTicks(30));
  const deliveries = ev.filter((e) => e.e === 'delivered');
  // 18 riders and a locomotive takes 6: three full loads, all delivered at the office. Nobody is left.
  expect(deliveries.map((e) => [e.station, e.n])).toEqual([
    [2, 6],
    [2, 6],
    [2, 6],
  ]);
  expect(at(w, 1).waiting).toEqual([]);
  // One load per round trip: the line's cycle, plus the extra dwell for 6 boarding at one end and 6 getting off at
  // the other.
  const gaps = deliveries.slice(1).map((e, i) => e.tick - deliveries[i]!.tick);
  const predicted = secondsToTicks(cycleSeconds(w, w.lines[0]!) + 2 * 6 * DWELL_PER_PASSENGER);
  // Every round trip takes the same number of ticks.
  expect(gaps[0]).toBe(gaps[1]);
  // That number is within 3 ticks of the prediction: arrivals and dwells end on whole ticks, so a little over.
  expect(Math.abs(gaps[0]! - predicted)).toBeLessThanOrEqual(3);
  expect(hashWorld(w)).toMatchInlineSnapshot(`"9b445d13ab564632"`);
});

test('2 · two lines: riders change at the shared station and finish on the other line', () => {
  // res 1 – ret 2 on line 4 (train 5); ret 2 – off 3 on line 6 (train 7).
  const w = makeWorld({
    rules,
    stations: [
      ['res', 100, 300],
      ['ret', 300, 300],
      ['off', 300, 100],
    ],
    lines: [
      [0, 1],
      [1, 2],
    ],
  });
  const [toOff1, toOff2, toRet] = [...pax('off', 2, 1), ...pax('ret', 1, 1)];
  at(w, 1).waiting.push(toOff1!, toOff2!, toRet!);
  const ev = run(w, secondsToTicks(30));
  expect(moves(ev)).toEqual([
    ['boarded', 5, 1, 3], // all three board line 4: its first leg is on both plans
    ['delivered', 4, 2, 1], // at ret, the ret rider is home
    ['alighted', 5, 2, 2], // and on the same stop the two for off get off to change
    ['boarded', 7, 2, 2], // line 6's train takes them on
    ['delivered', 6, 3, 2], // and they arrive
  ]);
  // Each change of line counts once per rider.
  expect(w.stats.transfers).toBe(2);
  // Per-line credit: line 4 carried three and delivered one, line 6 carried two and delivered both.
  expect([w.stats.lines[4], w.stats.lines[6]]).toMatchObject([
    { riders: 3, deliveries: 1 },
    { riders: 2, deliveries: 2 },
  ]);
  expect(hashWorld(w)).toMatchInlineSnapshot(`"634eb6eb7f958b5a"`);
});

// 1 res (100,100) → 2 off (300,100) → 3 ret (300,300) → 4 uni (100,300) → back to 1, closed by an extend.
const square = (): World =>
  makeWorld({
    rules,
    stations: [
      ['res', 100, 100],
      ['off', 300, 100],
      ['ret', 300, 300],
      ['uni', 100, 300],
    ],
    lines: [[0, 1, 2, 3]], // line 5, train 6 at res heading +1
  });

test('3 · a loop run both ways: each rider takes the shorter way round', () => {
  const w = square();
  // A second train placed at uni, the last stop, faces back along the line (more stops that way): −1.
  edit(w, { t: 'train.add', line: 5, near: 4 }); // train 7
  edit(w, { t: 'line.extend', line: 5, end: 'tail', stop: 1 }); // the loop closes. Each train keeps its heading
  // The extend closed the loop, and train 6 runs +1 while train 7 runs −1.
  expect([w.lines[0]!.loop, w.trains.map((t) => [t.id, t.dir])]).toEqual([
    true,
    [
      [6, 1],
      [7, -1],
    ],
  ]);
  const [toOff, toUni, toRet] = [...pax('off', 1, 1), ...pax('uni', 1, 1), ...pax('ret', 1, 1)];
  at(w, 1).waiting.push(toOff!, toUni!, toRet!);
  const ev = run(w, secondsToTicks(20));
  expect(moves(ev)).toEqual([
    // Train 7 (−1) calls first. uni is 1 stop its way, ret 2 either way (a tie: the first train wins), and
    // off is 3 its way against 1 the other way, so off waits.
    ['boarded', 7, 1, 2],
    ['boarded', 6, 1, 1], // train 6 (+1) takes off
    ['delivered', 5, 4, 1], // uni, over the closing pair 1 → 4
    ['delivered', 5, 2, 1], // off, one stop on +1
    ['delivered', 5, 3, 1], // ret, two stops on −1
  ]);
  // All three are delivered, and both trains are empty again.
  expect([w.stats.delivered, w.trains.map((t) => t.riders.length)]).toEqual([3, [0, 0]]);
  expect(hashWorld(w)).toMatchInlineSnapshot(`"8d6057d8eb6f0e01"`);
});

test('3b · a loop run one way only: a stop just behind is reached the long way round', () => {
  // The routing table once counted both directions of every loop. When every train runs one way, a rider whose
  // shorter way is the other one waited forever (D-80).
  const w = square();
  edit(w, { t: 'line.extend', line: 5, end: 'tail', stop: 1 }); // a loop, with only train 6, running +1
  const [toUni] = pax('uni', 1, 1);
  at(w, 1).waiting.push(toUni!);
  // uni is 1 stop back, which no train runs, so the only way is 3 stops forward: 1 → 2 → 3 → 4.
  expect(bestAt(w, 1, 'uni')).toBe(3);
  const ev = run(w, secondsToTicks(30));
  // Train 6 leaves its first stop empty (a new train only boards at its next stop), comes back round and takes the
  // rider. Three stops later the rider is delivered at uni.
  expect(moves(ev)).toEqual([
    ['boarded', 6, 1, 1],
    ['delivered', 5, 4, 1],
  ]);
  expect(hashWorld(w)).toMatchInlineSnapshot(`"0e1f6a58f6e6dbf4"`);
});

test('4 · no route: passengers wait in order, are passed by, and ride once a line reaches them', () => {
  // res 1 – off 2 on line 4 (train 5); uni 3 is on no line.
  const w = makeWorld({
    rules,
    stations: [
      ['res', 100, 300],
      ['off', 300, 300],
      ['uni', 300, 100],
    ],
    lines: [[0, 1]],
  });
  const stranded = pax('uni', 2, 1);
  at(w, 1).waiting.push(...stranded, ...pax('off', 1, 1));
  // There is no way to uni from res.
  expect(bestAt(w, 1, 'uni')).toBe(Infinity);
  let ev = run(w, secondsToTicks(30));
  // Only the off rider rides. The train calls at res more than once in 30 s and leaves the uni pair behind.
  expect(moves(ev)).toEqual([
    ['boarded', 5, 1, 1],
    ['delivered', 4, 2, 1],
  ]);
  expect(ev.filter((e) => e.e === 'trainArrived' && e.station === 1).length).toBeGreaterThan(1);
  // They are still there, first in line in their original order, and they count towards the queue.
  expect(ids(at(w, 1).waiting)).toEqual(ids(stranded));
  expect(w.stats.stations[1]!.peakWaiting).toBe(3);
  edit(w, { t: 'line.extend', line: 4, end: 'tail', stop: 3 }); // the line now reaches uni
  ev = run(w, secondsToTicks(30));
  // At the train's next call at res both board, and they arrive together.
  expect(moves(ev)).toEqual([
    ['boarded', 5, 1, 2],
    ['delivered', 4, 3, 2],
  ]);
  expect(hashWorld(w)).toMatchInlineSnapshot(`"ae012fc99e96126d"`);
});

test('5 · saturation: demand beyond capacity, so every train leaves full and the queue grows on schedule', () => {
  // res 1 – off 2, 400 apart, on line 3 (train 4). Passengers spawn ~0.8 s apart at each station (±30 %), but no
  // new stations do. A round trip takes ~15 s, in which ~18 arrive at each end for 6 seats.
  const w = makeWorld({
    rules: { ...rules, ...demandEvery(0.8) },
    stations: [
      ['res', 100, 300],
      ['off', 500, 300],
    ],
    lines: [[0, 1]],
  });
  for (const s of w.stations) s.nextSpawnTick = 0;
  const res = at(w, 1);
  const ev: SimEvent[] = [];
  const queueAfterCall: number[] = [];
  let firstOver = -1;
  for (let i = 0; i < secondsToTicks(60); i++) {
    const before = ev.length;
    step(w, [], ev);
    if (ev.slice(before).some((e) => e.e === 'boarded' && e.station === 1))
      queueAfterCall.push(res.waiting.length);
    if (firstOver < 0 && res.waiting.length > STATION_CAPACITY) firstOver = w.tick;
  }
  const boards = ev.filter((e) => e.e === 'boarded' && e.station === 1);
  // At least three calls at res in a minute, and each one fills the train: capacity, not demand, is the limit.
  expect(boards.length).toBeGreaterThanOrEqual(3);
  for (const b of boards) expect(b.e === 'boarded' && b.n).toBe(trainCapacity(w.trains[0]!));
  // Between calls more arrive than the 6 who leave, so the queue left behind is longer every time.
  for (let i = 1; i < queueAfterCall.length; i++)
    expect(queueAfterCall[i]!).toBeGreaterThan(queueAfterCall[i - 1]!);
  // Nobody is lost under the timer rule: the queue is everyone who spawned at res, less everyone who boarded.
  expect(res.waiting.length).toBe(w.stats.stations[1]!.spawned - boards.length * trainCapacity(w.trains[0]!));
  // The crowd timer starts on the tick the queue first passes capacity.
  const crowd = ev.filter((e) => (e.e === 'crowdStart' || e.e === 'crowdWarn') && e.station === 1);
  expect(crowd[0]).toMatchObject({ e: 'crowdStart', tick: firstOver });
  // The queue never drops back to capacity, so the timer fills without a break and each warning comes on the fill
  // schedule: level × CROWD_FILL_SECONDS after the start (±1 tick: the timer adds a float step every tick).
  expect(crowd.slice(1).map((e) => e.e === 'crowdWarn' && e.level)).toEqual([...CROWD_WARN_LEVELS]);
  crowd.slice(1).forEach((e, k) => {
    const due = firstOver + CROWD_WARN_LEVELS[k]! * CROWD_FILL_SECONDS * TICK_HZ - 1;
    expect(Math.abs(e.tick - due)).toBeLessThanOrEqual(1);
  });
  expect(hashWorld(w)).toMatchInlineSnapshot(`"acd047c50e4d2cba"`);
});

test('6 · a line deleted under a loaded train: it finishes the leg, everyone gets off, and the rest wait', () => {
  // res 1 – off 2 – ret 3 on line 4 (train 5), 200 apart.
  const w = makeWorld({
    rules,
    stations: [
      ['res', 100, 300],
      ['off', 300, 300],
      ['ret', 500, 300],
    ],
    lines: [[0, 1, 2]],
  });
  const toRet = pax('ret', 2, 1);
  at(w, 1).waiting.push(...pax('off', 2, 1), ...toRet);
  const t = w.trains[0]!;
  // Run until all four are aboard and the train is past halfway to off.
  until(w, () => t.riders.length === 4 && t.dist > 100, secondsToTicks(30));
  edit(w, { t: 'line.delete', line: 4 });
  // Nobody is put off between stations: the four stay aboard as the train runs on to off.
  expect([t.riders.length, t.to]).toEqual([4, 2]);
  let ev = run(w, secondsToTicks(5));
  expect(moves(ev)).toEqual([
    ['delivered', 4, 2, 2], // the two for off are home, credited to the deleted line
    ['alighted', 5, 2, 2], // the two for ret get off there
  ]);
  // They wait at the front of off's queue in the order they rode. The train has gone to the depot, so the line and
  // its locomotive are both back in stock: the city's starting 3 of each.
  expect(ids(at(w, 2).waiting)).toEqual(ids(toRet));
  expect([w.trains.length, w.inv.lines, w.inv.locos]).toEqual([0, w.city.start.lines, w.city.start.locos]);
  edit(w, { t: 'line.create', stops: [2, 3] }); // a new line off – ret (line 6, train 7)
  ev = run(w, secondsToTicks(15));
  // The new line's train takes them on to ret. All four are delivered and nobody was lost.
  expect(moves(ev)).toEqual([
    ['boarded', 7, 2, 2],
    ['delivered', 6, 3, 2],
  ]);
  expect([w.stats.delivered, w.stats.lost]).toEqual([4, 0]);
  expect(hashWorld(w)).toMatchInlineSnapshot(`"c1390377fa6bc239"`);
});
