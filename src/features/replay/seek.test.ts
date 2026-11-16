// Seeking (REPLAY-003): the world after seek(t) is the world a straight run reaches at t, every time, quickly, and
// within the keyframe memory cap.
import { describe, expect, test } from 'vitest';
import { CITIES } from '@/content/cities';
import { playUntil } from '@/sim/bot';
import { TICKS_PER_WEEK } from '@/sim/clock';
import { hashWorld } from '@/sim/hash';
import { rulesFor } from '@/sim/modes';
import { int, seedStreams } from '@/sim/rng';
import type { Command } from '@/sim/types';
import { createWorld } from '@/sim/world';
import { createGame } from '@/engine/game';
import { replayOf } from './format';
import { playFrom, runReplay } from './runner';
import { KEYFRAME_TICKS, Seeker } from './seek';

/** The longest of the bot's games found: 10.3 weeks, with the tides (TIDES-002; seed 4 before them, D-118). */
function botReplay(seed = 32) {
  const world = createWorld(seed, CITIES.verrow!, rulesFor('classic'));
  const log: { tick: number; cmd: Command }[] = [];
  playUntil(world, 40 * TICKS_PER_WEEK, log);
  return replayOf({ world, log })!;
}
const FILE = botReplay();
/** hashWorld at every tick of a straight run. */
const TRACE: string[] = [];
runReplay(FILE, { onTick: (w) => void TRACE.push(hashWorld(w)) });
const END = FILE.summary.ticks;

test('the replay is long enough to matter', () => {
  expect(END).toBeGreaterThan(9 * TICKS_PER_WEEK);
  expect(TRACE[END]).toBe(FILE.finalHash);
});

test('seek(t) lands on the straight run’s world for 50 random t, back and forth, before and after a full pass', () => {
  const rng = seedStreams(2026).demand;
  const seeker = new Seeker(FILE);
  const ts = Array.from({ length: 50 }, () => int(rng, 0, END));
  for (const t of ts) expect(hashWorld(seeker.seek(t)), `seek(${t})`).toBe(TRACE[t]);
  expect(seeker.stats.count).toBe(Math.floor(Math.max(...ts) / KEYFRAME_TICKS) + 1);
  runReplay(FILE, { onTick: seeker.capture }); // the first playback pass reaches the end
  for (const t of ts.reverse()) expect(hashWorld(seeker.seek(t)), `seek(${t})`).toBe(TRACE[t]);
});

test('the ends and past them; a keyframe tick exactly; a seeked world plays on to the final hash', () => {
  const seeker = new Seeker(FILE);
  expect(hashWorld(seeker.seek(-5))).toBe(TRACE[0]);
  expect(hashWorld(seeker.seek(END + 100))).toBe(FILE.finalHash);
  expect(hashWorld(seeker.seek(3 * KEYFRAME_TICKS))).toBe(TRACE[3 * KEYFRAME_TICKS]);
  const mid = seeker.seek(Math.floor(END / 2));
  expect(hashWorld(playFrom(mid, FILE))).toBe(FILE.finalHash);
  // A seek's world is the caller's: stepping it leaves the keyframes alone.
  expect(hashWorld(seeker.seek(Math.floor(END / 2)))).toBe(TRACE[Math.floor(END / 2)]);
});

describe('the memory cap', () => {
  test('over it, every other keyframe goes and seeking stays exact', () => {
    const full = new Seeker(FILE);
    full.seek(END);
    const cap = Math.floor(full.stats.bytes / 3);
    const thin = new Seeker(FILE, cap);
    thin.seek(END);
    expect(thin.stats.bytes).toBeLessThanOrEqual(cap);
    expect(thin.stats.every).toBe(4 * KEYFRAME_TICKS);
    for (let t = 0; t <= END; t += 997) expect(hashWorld(thin.seek(t)), `seek(${t})`).toBe(TRACE[t]);
  });

  test('a 10-week game is far under 8 MB', () => {
    const s = new Seeker(FILE);
    s.seek(END);
    expect(s.stats.every).toBe(KEYFRAME_TICKS);
    expect(s.stats.bytes).toBeLessThan(2_000_000);
  });
});

test('benchmark: the worst seek, a tick before each keyframe, is far under 150 ms once captured', () => {
  const seeker = new Seeker(FILE);
  seeker.seek(END);
  let worst = 0;
  for (let t = KEYFRAME_TICKS - 1; t <= END; t += KEYFRAME_TICKS) {
    const t0 = performance.now();
    seeker.seek(t);
    worst = Math.max(worst, performance.now() - t0);
  }
  console.info(`worst seek ${worst.toFixed(1)} ms over ${seeker.stats.count} keyframes`);
  expect(worst).toBeLessThan(150);
});

test('as a game controller’s script it plays the replay to its final hash, and carries on after a seek', () => {
  const seeker = new Seeker(FILE);
  const g = createGame({
    cityId: FILE.cityId,
    rules: FILE.rules,
    seed: FILE.seed,
    script: seeker.script,
    clock: { request: () => 0, cancel: () => {} },
    doc: { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} },
  });
  g.stepTicks(1000);
  expect(hashWorld(g.world)).toBe(TRACE[1000]);
  g.setWorld(seeker.seek(400));
  g.stepTicks(10);
  expect(hashWorld(g.world)).toBe(TRACE[410]);
  g.stepTicks(END + 50); // stops at the end
  expect(g.world.tick).toBe(END);
  expect(hashWorld(g.world)).toBe(FILE.finalHash);
  g.dispose();
});
