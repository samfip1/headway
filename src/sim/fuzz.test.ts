// Long-run fuzz (TEST-004): real cities, 20 000 ticks per seed, random commands (30 % deliberately invalid), and
// every invariant in checkInvariants every 30 ticks. 10 seeds by default; FUZZ_SEEDS=50 for the full set
// (`npm run test:fuzz`). A failure prints the seed, the tick and the accepted commands that reproduce it.
import { expect, test, vi } from 'vitest';
import { CITIES } from '@/content/cities';
import { applyCommand } from './commands';
import { checkInvariants } from './invariants';
import { rulesFor } from './modes';
import { float, int, pick, seedStreams } from './rng';
import { step } from './step';
import type { Command, RngState, SimEvent, World } from './types';
import { createWorld } from './world';

// The injected bug for the self-test: while on, line edits stop giving back the crossings they free.
const bug = vi.hoisted(() => ({ on: false }));
vi.mock('./inventory', async (importOriginal) => {
  const m = await importOriginal<typeof import('./inventory')>();
  return {
    ...m,
    refund: (w: World, kind: Parameters<typeof m.refund>[1], n?: number) =>
      bug.on && kind === 'crossings' ? undefined : m.refund(w, kind, n),
  };
});

const SEEDS = Number(import.meta.env.FUZZ_SEEDS ?? 10);
const TICKS = 20_000;
const CHECK_EVERY = 30;
const COMMAND_CHANCE = 1 / 8; // per tick: about 2 500 commands a seed
const INVALID_SHARE = 0.3;

/** Seed n's world: the two cities in turn, and both ways a full station can end. Never game over, so all
 * 20 000 ticks are played. */
function newWorld(seed: number): World {
  const city = CITIES[seed % 2 ? 'verrow' : 'port-calla']!;
  const overflow = seed % 3 ? 'timer' : 'giveUp';
  return createWorld(seed, city, rulesFor('classic', { tides: false, gameOver: false, overflow }));
}

type Pick = (r: RngState) => Command;

/** Commands a player could send: real ids, though many will still be refused (no crossings, a duplicate stop…). */
function validish(r: RngState, w: World): Command {
  const station = () => (w.stations.length ? pick(r, w.stations).id : 0);
  const line = w.lines.length ? pick(r, w.lines) : undefined;
  const l = line?.id ?? 0;
  const stop = () => (line ? pick(r, line.stops) : 0);
  const train = w.trains.length ? pick(r, w.trains).id : 0;
  const end = (): 'head' | 'tail' => (int(r, 0, 1) ? 'head' : 'tail');
  const options: Pick[] = [
    () => ({ t: 'line.create', stops: Array.from({ length: int(r, 2, 4) }, station) }),
    () => ({ t: 'line.create', stops: Array.from({ length: int(r, 2, 4) }, station) }),
    () => ({ t: 'line.extend', line: l, end: end(), stop: station() }),
    () => ({ t: 'line.extend', line: l, end: end(), stop: station() }),
    () => ({
      t: 'line.insert',
      line: l,
      after: int(r, 0, Math.max(0, (line?.stops.length ?? 2) - 1)),
      stop: station(),
    }),
    () => ({ t: 'line.removeStop', line: l, stop: stop() }),
    () => ({ t: 'line.truncate', line: l, end: end() }),
    () => ({ t: 'line.delete', line: l }),
    () => {
      const stops = (line?.stops ?? []).filter(() => int(r, 0, 3) > 0);
      if (int(r, 0, 1)) stops.splice(int(r, 0, stops.length), 0, station());
      return { t: 'line.replaceStops', line: l, stops, loop: int(r, 0, 3) === 0 };
    },
    () => ({ t: 'train.add', line: l, near: stop() }),
    () => ({ t: 'train.move', train, line: l, near: stop() }),
    () => ({ t: 'train.remove', train }),
    () => ({ t: 'car.add', train }),
    () => ({ t: 'car.remove', train }),
    () => ({ t: 'train.kind', train, kind: int(r, 0, 1) ? 'bullet' : 'standard' }),
    () => ({ t: 'interchange.place', station: station() }),
  ];
  return pick(r, options)(r);
}

/** Commands that must always be refused. */
function invalid(r: RngState, w: World): Command {
  const s = w.stations[0]?.id ?? 0;
  const l = w.lines[0]?.id ?? 0;
  const options: Pick[] = [
    () => ({ t: 'line.extend', line: w.nextId + 7, end: 'tail', stop: s }), // unknown line
    () => ({ t: 'train.remove', train: -1 }), // unknown train
    () => ({ t: 'interchange.place', station: w.nextId }), // unknown station
    () => ({ t: 'line.create', stops: [s] }), // too short
    () => ({ t: 'line.create', stops: [s, s] }), // the same stop twice
    () => ({ t: 'line.insert', line: l, after: pick(r, [-1, 0.5, Number.NaN, 1e9]), stop: s }), // no such gap
    () => ({ t: 'upgrade.choose', pick: 2 as 0 }), // a hostile replay's pick
    () => ({ t: 'zen.station', op: 'add', pos: { x: 100, y: 100 }, symbol: 'res' }), // not in this mode
    () => ({ t: 'line.teleport' }) as unknown as Command, // a type this version doesn't have
  ];
  return pick(r, options)(r);
}

interface Failure {
  seed: number;
  tick: number;
  problems: string[];
  log: Record<number, Command[]>; // accepted commands by tick: rejected ones change nothing, so they're left out
}
const tally = {
  accepted: new Map<string, number>(),
  rejected: 0,
  invalidAccepted: [] as Command[],
  delivered: 0,
  lost: 0,
  detours: 0, // trains seen finishing along an old track at a check
  shunts: 0, // trains seen shunting at a check
};

/** Play one seed. Returns the first broken invariant and what reproduces it, or null if all held. */
function fuzz(seed: number, ticks = TICKS): Failure | null {
  const w = newWorld(seed);
  const r = seedStreams(seed + 1_000_000).map; // the fuzzer's own stream, independent of the world's
  const log: Record<number, Command[]> = {};
  const ev: SimEvent[] = [];
  while (w.tick < ticks) {
    const cmds: [Command, boolean][] = [];
    if (float(r) < COMMAND_CHANCE) {
      const bad = float(r) < INVALID_SHARE;
      cmds.push([bad ? invalid(r, w) : validish(r, w), bad]);
    }
    if (w.status === 'awaitingUpgrade')
      cmds.push([{ t: 'upgrade.choose', pick: int(r, 0, 1) as 0 | 1 }, false]);
    for (const [cmd, bad] of cmds) {
      ev.length = 0;
      applyCommand(w, cmd, ev); // what step does first; one at a time so each refusal is known
      if (ev.some((e) => e.e === 'rejected')) tally.rejected++;
      else if (bad) tally.invalidAccepted.push(cmd);
      else {
        (log[w.tick] ??= []).push(cmd);
        tally.accepted.set(cmd.t, (tally.accepted.get(cmd.t) ?? 0) + 1);
      }
    }
    ev.length = 0;
    step(w, [], ev);
    if (w.tick % CHECK_EVERY === 0) {
      for (const t of w.trains) {
        if (t.detour) tally.detours++;
        else if (t.line === null) tally.shunts++;
      }
      const problems = checkInvariants(w);
      if (problems.length) return { seed, tick: w.tick, problems, log };
    }
  }
  tally.delivered += w.stats.delivered;
  tally.lost += w.stats.lost;
  return null;
}

/** Seed `seed`'s world after `log`'s commands, at `tick`. Paste a failure's log here to step through it. */
function replay(seed: number, log: Record<number, Command[]>, tick: number): World {
  const w = newWorld(seed);
  while (w.tick < tick) step(w, log[w.tick] ?? [], []);
  return w;
}

const report = (f: Failure) =>
  [
    `Invariant broken: seed ${f.seed}, tick ${f.tick}`,
    ...f.problems.map((p) => `  - ${p}`),
    `Reproduce in src/sim/fuzz.test.ts: checkInvariants(replay(${f.seed}, LOG, ${f.tick})), with`,
    `LOG = ${JSON.stringify(f.log)}`,
  ].join('\n');

const seeds = Array.from({ length: SEEDS }, (_, i) => i + 1);
test.each(seeds)('seed %i: 20 000 ticks of random commands keep every invariant', (seed) => {
  const f = fuzz(seed);
  if (f) expect.fail(report(f));
});

// Runs after the seeds (tests in a file run in order): the fuzz is only as good as what it reaches.
test('the fuzz reached every command and train state, and let nothing invalid through', () => {
  const missing = [
    'line.create',
    'line.extend',
    'line.insert',
    'line.removeStop',
    'line.truncate',
    'line.delete',
    'line.replaceStops',
    'train.add',
    'train.move',
    'train.remove',
    'car.add',
    'car.remove',
    'interchange.place',
    'upgrade.choose',
  ].filter((t) => !tally.accepted.get(t));
  expect(missing).toEqual([]);
  expect(tally.rejected).toBeGreaterThan(0);
  expect(tally.invalidAccepted).toEqual([]);
  expect(tally.delivered).toBeGreaterThan(0);
  expect(tally.lost).toBeGreaterThan(0);
  expect(tally.detours).toBeGreaterThan(0);
  expect(tally.shunts).toBeGreaterThan(0);
});

test('an injected bug is caught, with a seed and command log that reproduce it', () => {
  bug.on = true;
  try {
    let f: Failure | null = null;
    for (let seed = 1; seed <= 5 && !f; seed++) f = fuzz(seed);
    expect(f).not.toBeNull();
    expect(f!.problems.some((p) => p.startsWith('crossings:'))).toBe(true);
    expect(report(f!)).toContain(`seed ${f!.seed}, tick ${f!.tick}`);
    // The accepted commands alone, replayed from the seed, break the same way at the same tick.
    expect(checkInvariants(replay(f!.seed, f!.log, f!.tick))).toEqual(f!.problems);
  } finally {
    bug.on = false;
  }
});
