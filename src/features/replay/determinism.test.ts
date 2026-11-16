// Replays play their runs out exactly (REPLAY-002): 20 bot games are played live, then replayed from their files.
// e2e/determinism.spec.ts plays the same games in Chromium, Firefox and WebKit.
import { expect, test } from 'vitest';
import { CITIES } from '@/content/cities';
import { playUntil } from '@/sim/bot';
import { applyCommand } from '@/sim/commands';
import { TICKS_PER_WEEK } from '@/sim/clock';
import { hashWorld } from '@/sim/hash';
import { rulesFor } from '@/sim/modes';
import type { Command } from '@/sim/types';
import { createWorld } from '@/sim/world';
import { decodeReplay, encodeReplay, replayOf, type ReplayFile } from './format';
import { firstDivergence, runReplay, traceReplay } from './runner';
import { copyOf } from '@/features/editor/state';

const END = 40 * TICKS_PER_WEEK; // every bot game is over long before this
const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
/** Odd seeds in Verrow, even ones in Port Calla. */
const newWorld = (seed: number) =>
  createWorld(seed, CITIES[seed % 2 ? 'verrow' : 'port-calla']!, rulesFor('classic'));

/** A bot game played live to game over, and its replay as it comes back from a `.headway` file. */
function live(seed: number): ReplayFile {
  const world = newWorld(seed);
  const log: { tick: number; cmd: Command }[] = [];
  playUntil(world, END, log);
  const d = decodeReplay(encodeReplay(replayOf({ world, log })!));
  if (!d.ok) throw new Error(d.errors.join('; '));
  return d.replay;
}

/** hashWorld at every tick of the live game: the bot thinks and sends at a tick, then the tick runs. */
function liveTrace(seed: number): string[] {
  const w = newWorld(seed);
  const out = [hashWorld(w)];
  for (let t = 1; w.status !== 'over' && t <= END; t++) {
    playUntil(w, t);
    out.push(hashWorld(w));
  }
  return out;
}

const FILES = new Map(SEEDS.map((s) => [s, live(s)]));
/** Tracing hashes every tick, so the tests that trace use the shortest game. */
const [SHORT_SEED, SHORTEST] = [...FILES].reduce((a, b) => (b[1].summary.ticks < a[1].summary.ticks ? b : a));

test.each(SEEDS)('seed %i: the replay ends on the live run’s hash', (seed) => {
  const file = FILES.get(seed)!;
  const w = runReplay(file);
  expect(w.status).toBe('over');
  const hash = hashWorld(w);
  // Tracing is slow, so only a mismatch pays for it.
  const at = hash === file.finalHash ? null : firstDivergence(liveTrace(seed), traceReplay(file));
  expect(at, 'the first tick at which the replay leaves the live run').toBeNull();
  expect(hash).toBe(file.finalHash);
});

test('tick by tick, the replay is the live run', () => {
  expect(firstDivergence(liveTrace(SHORT_SEED), traceReplay(SHORTEST))).toBeNull();
});

test('the games are real ones: weeks long, with upgrades picked along the way', () => {
  for (const f of FILES.values()) {
    expect(f.summary.ticks).toBeGreaterThan(2 * TICKS_PER_WEEK);
    expect(f.log.some((e) => e.cmd.t === 'upgrade.choose')).toBe(true);
  }
});

test('`until` stops at that tick, and `onTick` sees every tick on the way, from the first', () => {
  const file = SHORTEST;
  const seen: number[] = [];
  const w = runReplay(file, { until: 900, onTick: (w) => seen.push(w.tick) });
  expect(w.tick).toBe(900);
  expect(seen).toEqual(Array.from({ length: 901 }, (_, t) => t));
  const trace = traceReplay(file);
  expect(trace).toHaveLength(file.summary.ticks + 1);
  expect(hashWorld(w)).toBe(trace[900]);
  expect(trace.at(-1)).toBe(file.finalHash);
});

test('a mismatch names the first tick at which the runs part', () => {
  const file = SHORTEST;
  // Leave out the first line the bot built: the worlds are the same until the tick after it was sent.
  const i = file.log.findIndex((e) => e.cmd.t === 'line.create');
  const cut = { ...file, log: file.log.toSpliced(i, 1) };
  expect(firstDivergence(traceReplay(file), traceReplay(cut))).toBe(file.log[i]!.tick + 1);
  expect(firstDivergence(['a', 'b'], ['a', 'b'])).toBeNull();
  expect(firstDivergence(['a', 'b'], ['a'])).toBe(1); // one run stopped early
});

test('a log that stops while an upgrade is on offer ends there, without hanging', () => {
  const file = FILES.get(2)!;
  const i = file.log.findIndex((e) => e.cmd.t === 'upgrade.choose');
  const w = runReplay({ ...file, log: file.log.slice(0, i) });
  expect(w.status).toBe('awaitingUpgrade');
  expect(w.tick).toBe(file.log[i]!.tick);
});

test('a run the player ended (Endless) replays to its final hash: End run, at the last tick, goes in too', () => {
  const world = createWorld(5, CITIES.verrow!, rulesFor('endless'));
  const log: { tick: number; cmd: Command }[] = [];
  playUntil(world, 3000, log);
  log.push({ tick: world.tick, cmd: { t: 'run.end' } }); // as game.queue does
  applyCommand(world, { t: 'run.end' }, []);
  log.push({ tick: world.tick, cmd: { t: 'line.delete', line: world.lines[0]!.id } }); // after the end: not applied
  const file = replayOf({ world, log })!;
  const back = runReplay(file);
  expect(back.status).toBe('over');
  expect(hashWorld(back)).toBe(file.finalHash);
  expect(back.lines).toHaveLength(world.lines.length);
});

test('a custom map travels inside its replay and plays out the same (MODE-004)', () => {
  const map = copyOf(CITIES.verrow!);
  const world = createWorld(3, map, rulesFor('custom'));
  const log: { tick: number; cmd: Command }[] = [];
  playUntil(world, END, log);
  const text = encodeReplay(replayOf({ world, log })!);
  const d = decodeReplay(text);
  if (!d.ok) throw new Error(d.errors.join('; '));
  expect(d.replay.city).toEqual(map);
  expect(hashWorld(runReplay(d.replay))).toBe(d.replay.finalHash);
  expect(runReplay(d.replay).stats).toEqual(world.stats);
  // A map that isn't valid, or doesn't match its id, is refused
  const bad = (change: (r: { city: Record<string, unknown>; cityId: string }) => void) => {
    const r = JSON.parse(text) as { city: Record<string, unknown>; cityId: string };
    change(r);
    return decodeReplay(JSON.stringify(r)).ok;
  };
  expect(bad((r) => (r.city.maxLines = 99))).toBe(false);
  expect(bad((r) => (r.cityId = 'map-other'))).toBe(false);
  expect(bad((r) => ((r.city.id = 'verrow'), (r.cityId = 'verrow')))).toBe(false); // can't stand in for a city
});
