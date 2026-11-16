// The replay runner (REPLAY-002, tech spec §12): rebuilds a run from its seed, city and rules and feeds each logged
// command back at its tick. A tick's commands go in before that tick's systems: the game applied them at once,
// paused or not, and nothing ran between them and the next step (tech spec §4).
import { applyCommand } from '@/sim/commands';
import { hashWorld } from '@/sim/hash';
import { runEnded } from '@/sim/progression';
import { step } from '@/sim/step';
import type { Command, SimEvent, World } from '@/sim/types';
import { createWorld } from '@/sim/world';
import { cityOf, type ReplayFile } from './format';

export interface RunOptions {
  /** The tick to stop at. Default: the tick the run ended at. */
  until?: number;
  /**
   * Called at every tick the replay reaches, the first one included, before that tick's commands go in. `events`
   * are the ones from the step that got there.
   */
  onTick?: (w: Readonly<World>, events: readonly SimEvent[]) => void;
}

/** The world of a replay, played to `until`, or to game over if that comes first. */
export const runReplay = (file: ReplayFile, opts?: RunOptions): World =>
  playFrom(createWorld(file.seed, cityOf(file), file.rules), file, opts);

/** Plays `w`, a world of this replay at any tick before that tick's commands went in, on to `until`. Changes `w`. */
export function playFrom(
  w: World,
  file: ReplayFile,
  { until = file.summary.ticks, onTick }: RunOptions = {},
): World {
  const ev: SimEvent[] = [];
  let i = firstAt(file.log, w.tick);
  for (;;) {
    onTick?.(w, ev);
    if (runEnded(w) || w.tick >= until) {
      // At the run's last tick its last commands go in too: End run (MODE-003) is one. The game applied none once
      // the run was over, so neither does this.
      if (w.tick === file.summary.ticks)
        while (!runEnded(w) && file.log[i]?.tick === w.tick) applyCommand(w, file.log[i++]!.cmd, ev);
      return w;
    }
    const tick = w.tick;
    const cmds: Command[] = [];
    while (file.log[i]?.tick === tick) cmds.push(file.log[i++]!.cmd);
    ev.length = 0;
    step(w, cmds, ev);
    if (w.tick === tick) return w; // still waiting for an upgrade the log never picks: the run was left there
  }
}

/** The index of the first log entry at or after `tick` (the log is in tick order). */
export function firstAt(log: ReplayFile['log'], tick: number): number {
  let lo = 0;
  let hi = log.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (log[mid]!.tick < tick) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** hashWorld at every tick the replay reaches, indexed by tick. Slow; for finding where two runs part. */
export function traceReplay(file: ReplayFile): string[] {
  const out: string[] = [];
  runReplay(file, { onTick: (w) => out.push(hashWorld(w)) });
  return out;
}

/** The first tick at which two traces differ, or null if they never do. */
export function firstDivergence(a: readonly string[], b: readonly string[]): number | null {
  for (let t = 0; t < Math.max(a.length, b.length); t++) if (a[t] !== b[t]) return t;
  return null;
}
