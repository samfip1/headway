// The single entry point that advances the simulation (tech spec §6, tick pipeline).
import { isWeekEnd } from './clock';
import { applyCommand } from './commands';
import { spawnStations } from './map';
import { spawnPassengers } from './passengers';
import { checkGameOver, endWeek, ridershipOffer, runEnded, updateCrowding } from './progression';
import { updateStats } from './stats';
import { advanceTrains } from './trains';
import type { Command, SimEvent, World } from './types';

type System = (w: World, ev: SimEvent[]) => void;

// Only advanceClock touches `tick`, and it is not exported.
function advanceClock(w: World, ev: SimEvent[]): void {
  w.tick++;
  if (isWeekEnd(w.tick)) endWeek(w, ev);
}

/** Fixed order: replays and the golden hash depend on it. */
export const PIPELINE: readonly System[] = [
  advanceClock,
  spawnStations,
  spawnPassengers,
  advanceTrains,
  ridershipOffer,
  updateCrowding,
  checkGameOver,
  updateStats,
];

/**
 * Apply this tick's commands, then run every system once. While awaiting an upgrade choice only the commands are
 * applied; once the game is over, nothing is. Events go into the caller's array.
 */
export function step(w: World, cmds: readonly Command[], ev: SimEvent[]): void {
  if (runEnded(w)) return; // won or lost, nothing changes any more (PROG-006)
  for (const cmd of cmds) applyCommand(w, cmd, ev);
  if (w.status !== 'running') return;
  for (const system of PIPELINE) system(w, ev);
}
