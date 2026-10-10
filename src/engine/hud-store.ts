// What the HUD shows (CORE-006, tech spec §10): a small snapshot of the game that React reads through
// useSyncExternalStore. It is republished at most every 100 ms, or at once on the events the player must see
// straight away, and only when something changed. Unchanged fields keep their identity, so a component that selects
// one field re-renders only when that field changes.
import { clockOf, TICKS_PER_DAY } from '@/sim/clock';
import { evaluate, type ObjectiveStatus } from '@/sim/objectives';
import { lineCap } from '@/sim/progression';
import { busyRow, tideRow, tideSpan } from '@/sim/tides';
import type { Id, Inventory, SimEvent, TideRow, UpgradeOffer, World } from '@/sim/types';
import type { Speed } from './game';

export const HUD_INTERVAL_MS = 100;
const URGENT: ReadonlySet<SimEvent['e']> = new Set([
  'weekEnded',
  'offerEarned',
  'upgradeApplied',
  'gameOver',
  'rejected',
  'netChanged',
]);

export interface HudSnapshot {
  score: number;
  lost: number; // passengers who gave up (Endless)
  week: number; // from 1
  day: number; // 0 = Mon … 6 = Sun
  speed: Speed;
  paused: boolean;
  status: World['status'];
  inv: Inventory; // available now
  owned: Inventory; // ever owned: line slots past owned.lines are locked (in Zen, every slot is open)
  unlimited: boolean; // Zen: nothing runs out, so the dock shows no counts
  lineCap: number; // line slots in this game: the strip shows this many
  lines: readonly { id: Id; slot: number; stops: number; trains: number }[];
  crowding: readonly { station: Id; crowd: number }[]; // stations whose overcrowding timer is running
  offer: UpgradeOffer | null;
  ridership: boolean; // offers come with deliveries, not weeks (Endless)
  objective: ObjectiveStatus | null; // a challenge's progress (DAILY-002)
  tide: TideDial | null; // the clock's day ring when Living City is on (TIDES-003)
}

/**
 * The tide dial (TIDES-003): how far through the day it is, in DIAL_STEPS steps so the clock re-renders a few times
 * a second at most, and the rush that is on now or comes next, as fractions of the day. Flat, so it keeps its
 * identity while nothing moves.
 */
export interface TideDial {
  at: number;
  /** "Morning rush", or null when there's no rush now or in the next part of the day. */
  rush: string | null;
  soon: boolean;
  from: number;
  to: number;
}
const DIAL_STEPS = 40;
const RUSH: Record<TideRow, string> = {
  dawn: 'Early rush',
  am: 'Morning rush',
  mid: 'Midday rush',
  pm: 'Evening rush',
  night: 'Night rush',
  weekend: 'Weekend rush',
};

function dial(w: Readonly<World>): TideDial | null {
  if (!w.rules.tides) return null;
  const inDay = w.tick % TICKS_PER_DAY;
  const at = Math.floor((inDay * DIAL_STEPS) / TICKS_PER_DAY) / DIAL_STEPS;
  const now = tideSpan(w.tick);
  const soon = !busyRow(w, tideRow(w.tick));
  const span = soon ? tideSpan(now.to) : now;
  if (!busyRow(w, tideRow(span.from))) return { at, rush: null, soon: false, from: 0, to: 0 };
  const day = w.tick - inDay;
  return {
    at,
    rush: RUSH[tideRow(span.from)],
    soon,
    from: (span.from - day) / TICKS_PER_DAY, // the next part can start tomorrow: past 1
    to: (span.to - day) / TICKS_PER_DAY,
  };
}

export interface HudStore {
  getSnapshot(): HudSnapshot;
  subscribe(fn: () => void): () => void;
}

const sameFields = (a: object, b: object): boolean => {
  const ka = Object.keys(a);
  return (
    ka.length === Object.keys(b).length &&
    ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  );
};

/** `prev` when `next` holds the same values (objects one level deep, arrays element by element), else `next`. */
function reuse<T>(prev: T, next: T): T {
  if (Array.isArray(prev) && Array.isArray(next))
    return prev.length === next.length && next.every((x, i) => sameFields(x, prev[i])) ? prev : next;
  if (prev && next && typeof prev === 'object' && typeof next === 'object')
    return sameFields(prev, next) ? prev : next;
  return next;
}

/** The snapshot for `w`. Fields equal to `prev`'s keep their identity, and `prev` itself comes back if all do. */
export function derive(w: Readonly<World>, speed: Speed, paused: boolean, prev?: HudSnapshot): HudSnapshot {
  const { week, day } = clockOf(w.tick);
  const { owned, ...inv } = w.inv;
  const next: HudSnapshot = {
    score: w.stats.delivered,
    lost: w.stats.lost,
    week,
    day,
    speed,
    paused,
    status: w.status,
    inv,
    owned: { ...owned, ...(w.rules.unlimited && { lines: lineCap(w) }) }, // a copy: the world's is mutated in place
    unlimited: w.rules.unlimited,
    lineCap: lineCap(w),
    lines: w.lines.map((l) => ({
      id: l.id,
      slot: l.slot,
      stops: l.stops.length,
      trains: w.trains.filter((t) => t.line === l.id).length,
    })),
    crowding: w.stations.filter((s) => s.crowd > 0).map((s) => ({ station: s.id, crowd: s.crowd })),
    offer: w.offer,
    ridership: w.rules.upgrades === 'ridership',
    objective: evaluate(w),
    tide: dial(w),
  };
  if (!prev) return next;
  let changed = false;
  for (const k of Object.keys(next) as (keyof HudSnapshot)[]) {
    (next as unknown as Record<string, unknown>)[k] = reuse(prev[k], next[k]);
    changed ||= next[k] !== prev[k];
  }
  return changed ? next : prev;
}

/** The store, plus `frame` and `publish` for the controller that owns it. */
export function createHudStore(
  world: () => Readonly<World>,
  controls: () => { speed: Speed; paused: boolean },
) {
  const listeners = new Set<() => void>();
  let snap = derive(world(), controls().speed, controls().paused);
  let since = 0; // ms since the last check
  const publish = () => {
    const { speed, paused } = controls();
    const next = derive(world(), speed, paused, snap);
    if (next === snap) return;
    snap = next;
    for (const fn of listeners) fn();
  };
  return {
    getSnapshot: () => snap,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    publish,
    /** Once per frame: republishes if 100 ms have passed or an urgent event came in, and anything changed. */
    frame(ms: number, events: readonly SimEvent[]) {
      since += ms;
      if (since < HUD_INTERVAL_MS && !events.some((e) => URGENT.has(e.e))) return;
      since = 0;
      publish();
    },
  };
}
