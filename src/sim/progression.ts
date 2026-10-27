// Weekly upgrades (PROG-003, tech spec §7.9): a free locomotive, a choice of two upgrades, and a pause until
// the player picks. The offer pool is the keys of OFFER_AMOUNTS (balance.ts), so pool and amounts cannot drift.
import {
  CROWD_DRAIN_SECONDS,
  CROWD_FILL_SECONDS,
  CROWD_WARN_LEVELS,
  CROWD_WARN_REARM,
  DT,
  GIVE_UP_CROWD_RESET,
  OFFER_AMOUNTS,
  OFFER_DRAWS_PER_WEEK,
  RIDERSHIP_OFFERS,
  WEEKLY_FREE_LOCOS,
} from '@/content/balance';
import { clockOf } from './clock';
import { grant } from './inventory';
import { evaluate, updateObjective } from './objectives';
import { moveWhere, overflow } from './queues';
import { u32 } from './rng';
import { stationStats } from './stats';
import type {
  Command,
  Id,
  OfferKind,
  RejectReason,
  ResourceKind,
  RunResult,
  SimEvent,
  UpgradeOffer,
  World,
} from './types';

const POOL = Object.keys(OFFER_AMOUNTS) as OfferKind[];
/** The inventory each upgrade adds to. */
export const OFFER_RESOURCE: Record<OfferKind, ResourceKind> = {
  line: 'lines',
  car: 'cars',
  interchange: 'interchanges',
  crossings: 'crossings',
};

/** The most lines this game can ever own: the city's maximum, or the mode's cap if lower. */
export const lineCap = (w: Readonly<World>): number =>
  Math.min(w.city.maxLines, w.rules.lineCap ?? w.city.maxLines);

/** Two different upgrades from the eligible pool. Always OFFER_DRAWS_PER_WEEK draws, so the stream never shifts. */
export function makeOffer(w: World): UpgradeOffer {
  const pool = POOL.filter((k) => k !== 'line' || w.inv.owned.lines < lineCap(w)); // ≥ 3 kinds remain
  const draws = Array.from({ length: OFFER_DRAWS_PER_WEEK }, () => u32(w.rng.offers));
  const first = pool[draws[0]! % pool.length]!;
  const rest = pool.filter((k) => k !== first);
  return { options: [first, rest[draws[1]! % rest.length]!] };
}

/** A free locomotive and a pick of two, and the world waits for the pick. */
function offer(w: World): UpgradeOffer {
  grant(w, 'locos', WEEKLY_FREE_LOCOS);
  w.offer = makeOffer(w);
  w.status = 'awaitingUpgrade';
  return w.offer;
}

/** At each week boundary, in 'weekly' upgrade modes only (Zen has none; Endless earns them: ridershipOffer). */
export function endWeek(w: World, ev: SimEvent[]): void {
  if (w.rules.upgrades !== 'weekly') return;
  ev.push({ tick: w.tick, e: 'weekEnded', week: clockOf(w.tick).week - 1, offer: offer(w) });
}

/**
 * Under 'ridership' (Endless, MODE-003) the weekly package comes with deliveries instead: the first after
 * RIDERSHIP_OFFERS.first, and each gap after it `growth` times the one before (150, then 165 more, then 181.5 more).
 */
export function ridershipOffer(w: World, ev: SimEvent[]): void {
  const r = w.ridership;
  if (!r || w.stats.delivered < r.next) return;
  r.gap *= RIDERSHIP_OFFERS.growth;
  r.next += r.gap;
  ev.push({ tick: w.tick, e: 'offerEarned', delivered: w.stats.delivered, offer: offer(w) });
}

export function chooseUpgrade(
  w: World,
  cmd: Extract<Command, { t: 'upgrade.choose' }>,
  ev: SimEvent[],
): RejectReason | undefined {
  const kind = w.offer?.options[cmd.pick]; // offer is set exactly while awaitingUpgrade; pick may come from a hostile replay
  if (!kind) return 'notAllowed';
  grant(w, OFFER_RESOURCE[kind], OFFER_AMOUNTS[kind]);
  w.offer = null;
  w.status = 'running';
  ev.push({ tick: w.tick, e: 'upgradeApplied', kind });
  return undefined;
}

/**
 * Overcrowding (PROG-004, tech spec §7.8). Over capacity, a station's timer fills in CROWD_FILL_SECONDS; otherwise
 * it drains in CROWD_DRAIN_SECONDS. Events fire on transitions only: crowdStart as it leaves 0, crowdEnd as it gets
 * back to 0, and crowdWarn at each level, once until the timer drops below CROWD_WARN_REARM. A full timer is game
 * over under 'timer' (checkGameOver reads it); under 'giveUp' the excess leave instead; 'ignore' never fills.
 */
export function updateCrowding(w: World, ev: SimEvent[]): void {
  const fills = w.rules.overflow !== 'ignore';
  for (const s of w.stations) {
    const before = s.crowd;
    const over = fills && overflow(s) > 0;
    s.crowd = Math.min(
      1,
      Math.max(0, s.crowd + (over ? DT / CROWD_FILL_SECONDS : -DT / CROWD_DRAIN_SECONDS)),
    );
    const st = stationStats(w, s.id);
    st.peakWaiting = Math.max(st.peakWaiting, s.waiting.length);
    if (over) st.crowdSeconds += DT;
    if (s.crowd >= 1 && w.rules.overflow === 'giveUp') {
      const n = moveWhere(s.waiting, null, () => true, overflow(s)); // the longest-waiting give up
      w.stats.lost += n;
      s.crowd = GIVE_UP_CROWD_RESET;
      ev.push({ tick: w.tick, e: 'gaveUp', station: s.id, n });
    }
    if (before === 0 && s.crowd > 0) ev.push({ tick: w.tick, e: 'crowdStart', station: s.id });
    if (before > 0 && s.crowd === 0) ev.push({ tick: w.tick, e: 'crowdEnd', station: s.id });
    if (s.crowd < CROWD_WARN_REARM) s.warned = 0;
    for (let k = s.warned ?? 0; k < CROWD_WARN_LEVELS.length && s.crowd >= CROWD_WARN_LEVELS[k]!; k++) {
      ev.push({ tick: w.tick, e: 'crowdWarn', station: s.id, level: CROWD_WARN_LEVELS[k]! });
      s.warned = k + 1;
    }
  }
}

/** The top 3 ids of a per-entity stats record by `score`; ties go to the lower id. */
function top3<T>(rec: Record<Id, T>, score: (x: T) => number): Id[] {
  return Object.keys(rec)
    .map(Number)
    .sort((a, b) => score(rec[b]!) - score(rec[a]!) || a - b)
    .slice(0, 3);
}

/** The run is over, won or lost: nothing changes any more. */
export const runEnded = (w: Readonly<World>): boolean => w.status === 'over' || w.status === 'won';

/**
 * Game over (PROG-006, FR-PROG-04/05): in modes that can be lost, a full overcrowding timer ends the run, and the
 * cause is the lowest-id full station. Then a challenge's objective (DAILY-002): met, the run is won; out of time,
 * it's lost.
 */
export function checkGameOver(w: World, ev: SimEvent[]): void {
  if (w.rules.gameOver) {
    let cause: Id | null = null;
    for (const s of w.stations) if (s.crowd >= 1 && (cause === null || s.id < cause)) cause = s.id;
    if (cause !== null) return endRun(w, cause, ev);
  }
  if (!w.rules.objective) return;
  updateObjective(w);
  const o = evaluate(w)!;
  if (o.done) endRun(w, null, ev, 'won');
  else if (o.failed) endRun(w, null, ev, 'outOfTime');
}

/**
 * The run is over: `cause` is the station that couldn't cope, or null when the player ended it (Endless) or the
 * objective decided it (`result`). The summary is plain data in `world.over`, and from then on `step` does nothing.
 */
export function endRun(w: World, cause: Id | null, ev: SimEvent[], result?: RunResult): void {
  const { stats } = w;
  const riders = Object.values(stats.lines).reduce((n, l) => n + l.riders, 0);
  w.status = result === 'won' ? 'won' : 'over';
  w.offer = null;
  w.over = {
    score: stats.delivered,
    ticks: w.tick,
    cause,
    ...(result && { result }),
    busiest: top3(stats.stations, (s) => s.delivered + s.spawned),
    topLines: top3(stats.lines, (l) => l.riders).map((line) => ({
      line,
      share: riders ? stats.lines[line]!.riders / riders : 0,
    })),
    weekly: [...stats.weekly],
  };
  ev.push({ tick: w.tick, e: 'gameOver', station: cause, ...(result && { result }) });
}
