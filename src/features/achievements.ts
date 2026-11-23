// Achievements (PROG-007): the tally a run's events build, the checks run on it after every batch of events and again
// at game over, and what's been earned, kept in localStorage with the day it happened. Earned once, kept for good.
import { type Achievement, type AchievementCtx, ACHIEVEMENTS, type Tally } from '@/content/achievements';
import type { ModeId } from '@/sim/modes';
import { get as getRecords, type Records } from '@/persist/records';
import { clockOf } from '@/sim/clock';
import { busyRow, tidePhase, tideRow, tideSpan } from '@/sim/tides';
import type { SimEvent, World } from '@/sim/types';

export const KEY = 'hw.achievements.v1';

/** Earned achievements: id → when, in ms since 1970. */
export type Earned = Record<string, number>;

export function earned(): Earned {
  let d: unknown;
  try {
    d = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? 'null');
  } catch {
    d = undefined;
  }
  const got = (d as { v?: unknown; got?: unknown } | null)?.got;
  if (!d || (d as { v?: unknown }).v !== 1 || typeof got !== 'object' || got === null) return {};
  return Object.fromEntries(
    Object.entries(got).filter(
      (e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1]),
    ),
  );
}

export function newTally(): Tally {
  return {
    night: 0,
    cleanRushes: 0,
    mostLines: 0,
    closeCall: false,
    part: { from: 0, to: 0, rush: false, warned: false },
    hot: [],
  };
}

/** Closes the part of the day the tally was in, if `tick` is past it, and opens the one holding `tick`. */
function partAt(t: Tally, w: Readonly<World>, tick: number) {
  if (tick < t.part.to) return;
  if (t.part.rush) t.cleanRushes = t.part.warned ? 0 : t.cleanRushes + 1;
  const { from, to } = tideSpan(tick);
  t.part = { from, to, rush: clockOf(tick).week >= 5 && busyRow(w, tideRow(tick)), warned: false };
}

/** Adds a batch of events to the tally. `w` is the world they came from, as it is now. */
export function tallyEvents(t: Tally, events: readonly SimEvent[], w: Readonly<World>): void {
  for (const e of events) {
    partAt(t, w, e.tick);
    if (e.e === 'delivered' && w.rules.tides && tidePhase(e.tick).phase === 'night') t.night += e.n;
    else if (e.e === 'crowdWarn') {
      t.part.warned = true;
      if (e.level === 0.8 && !t.hot.includes(e.station)) t.hot.push(e.station);
    } else if (e.e === 'crowdEnd' && t.hot.includes(e.station)) t.closeCall = true;
  }
  partAt(t, w, w.tick);
  t.mostLines = Math.max(t.mostLines, w.lines.length);
}

/** The achievements `ctx` meets that aren't in `have`. None in Zen, or on a player's own map, which could be made easy. */
export function newlyEarned(ctx: AchievementCtx, have: Earned): Achievement[] {
  if (ctx.mode === 'zen' || ctx.mode === 'custom') return [];
  return ACHIEVEMENTS.filter((a) => !(a.id in have) && a.check(ctx));
}

/** Checks `ctx`, adds whatever it newly earns to `have` and stores it, and returns that. */
export function award(ctx: AchievementCtx, have: Earned = earned(), now = Date.now()): Achievement[] {
  const got = newlyEarned(ctx, have);
  if (!got.length) return got;
  for (const a of got) have[a.id] = now;
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify({ v: 1, got: have }));
  } catch (e) {
    console.warn("Achievements couldn't be saved:", e);
  }
  return got;
}

/**
 * One run's achievements: `see` each batch of events, `end` at game over with the records that count it.
 * ponytail: the tally lives with the screen, so a continued save starts it again (night deliveries, the rush run).
 */
export function tracker(mode: ModeId) {
  const tally = newTally();
  const have = earned(); // read once: the checks run after every batch of events
  let records: Records = getRecords();
  return {
    tally,
    see(events: readonly SimEvent[], world: Readonly<World>): Achievement[] {
      tallyEvents(tally, events, world);
      return award({ world, mode, records, tally, streak: 0 }, have);
    },
    end(world: Readonly<World>, streak = 0): Achievement[] {
      records = getRecords();
      return award({ world, mode, records, tally, streak }, have);
    },
  };
}
