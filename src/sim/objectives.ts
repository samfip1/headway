// Challenge objectives (DAILY-002, product spec F4): how far a run is towards its objective, whether it's met or can
// no longer be, and a short label for the HUD. `evaluate` only reads the world; the interchange clock it reads is
// kept by `updateObjective`, which checkGameOver runs every tick, so both replay exactly. A cap on lines is the
// `lineCap` rule, which the line commands already enforce, not an objective.
import { TICK_HZ } from '@/content/balance';
import { TICKS_PER_WEEK } from './clock';
import { overflow } from './queues';
import type { World } from './types';

export interface ObjectiveStatus {
  progress: number; // 0..1
  done: boolean;
  failed: boolean;
  label: string; // "312 / 500 delivered"
}

/** Game time as m:ss. */
const clock = (ticks: number) => {
  const s = Math.floor(ticks / TICK_HZ);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Where `w` stands on its objective, or null when its rules have none. */
export function evaluate(w: Readonly<World>): ObjectiveStatus | null {
  const o = w.rules.objective;
  if (!o) return null;
  if (o.kind === 'deliver') {
    const d = Math.min(w.stats.delivered, o.n);
    const done = d >= o.n;
    const by = o.withinWeeks;
    return {
      progress: d / o.n,
      done,
      failed: !done && by !== undefined && w.tick >= by * TICKS_PER_WEEK,
      label: `${d} / ${o.n} delivered${by === undefined ? '' : ` by week ${by}`}`,
    };
  }
  if (o.kind === 'survive') {
    const end = o.weeks * TICKS_PER_WEEK;
    const t = Math.min(w.tick, end);
    return {
      progress: t / end,
      done: t >= end,
      failed: false, // losing is game over, as ever
      label: `${Math.floor(t / TICKS_PER_WEEK)} / ${o.weeks} weeks`,
    };
  }
  const end = o.minutes * 60 * TICK_HZ;
  const calm = Math.min(w.calm ?? 0, end);
  return {
    progress: calm / end,
    done: calm >= end,
    failed: false,
    label: `${clock(calm)} / ${clock(end)} calm`,
  };
}

/**
 * The interchange clock: it runs while there's at least one interchange and none is over capacity, and any
 * overflow sends it back to 0. With no interchange yet it waits, or a run that never placed one would win.
 */
export function updateObjective(w: World): void {
  if (w.rules.objective?.kind !== 'calmInterchanges') return;
  let any = false;
  for (const s of w.stations) {
    if (!s.interchange) continue;
    if (overflow(s) > 0) return void (w.calm = 0);
    any = true;
  }
  w.calm = any ? (w.calm ?? 0) + 1 : 0;
}
