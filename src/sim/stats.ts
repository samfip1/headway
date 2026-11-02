// Counters for the game-over screen, Pulse and achievements (PROG-005). Each is bumped by the system that causes
// it; per-entity records are created on first use and kept after the entity is removed.
import { isWeekEnd } from './clock';
import type { Id, LineStats, StationStats, World } from './types';

export const stationStats = (w: World, id: Id): StationStats =>
  (w.stats.stations[id] ??= { spawned: 0, delivered: 0, peakWaiting: 0, crowdSeconds: 0 });

export const lineStats = (w: World, id: Id): LineStats =>
  (w.stats.lines[id] ??= { riders: 0, deliveries: 0, distance: 0 });

/** The pipeline's last system: at each week end, a snapshot of where things stand (delivered is the running score). */
/** Of the passengers whose trip is over, the share delivered rather than lost: 1 before anyone's trip ends. */
export const efficiency = ({
  delivered,
  lost,
}: Readonly<Pick<World['stats'], 'delivered' | 'lost'>>): number =>
  delivered + lost ? delivered / (delivered + lost) : 1;

export function updateStats(w: World): void {
  if (!isWeekEnd(w.tick)) return;
  w.stats.weekly.push({
    delivered: w.stats.delivered,
    waiting: w.stations.reduce((n, s) => n + s.waiting.length, 0),
    lines: w.lines.length,
    trains: w.trains.length,
  });
}
