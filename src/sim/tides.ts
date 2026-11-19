// Commute Tides (TIDES-001, tech spec §7.10, product spec §8.1): which part of the day it is, from the tick alone with
// whole-number arithmetic, and the city's factors for it. Neutral when the rules switch tides off. Passenger spawning
// reads them (TIDES-002, passengers.ts).
import { DEFAULT_TIDES, TIDE_PHASE_STARTS } from '@/content/balance';
import { clockOf, TICKS_PER_DAY } from './clock';
import type { Symbol, TidePhase, TideRow, World } from './types';

export const TIDE_PHASES: readonly TidePhase[] = ['dawn', 'am', 'mid', 'pm', 'night'];
/** Each phase's first tick within the day. */
const START = TIDE_PHASE_STARTS.map((p) => (TICKS_PER_DAY * p) / 100);

/** Which part of the day a tick into it falls in, as an index into START. */
function partOf(inDay: number): number {
  let i = START.length - 1;
  while (inDay < START[i]!) i--;
  return i;
}

/** The part of the day, whether it's Saturday or Sunday, and how far through the part (0 ≤ t < 1). */
export function tidePhase(tick: number): { phase: TidePhase; weekend: boolean; t: number } {
  const inDay = tick % TICKS_PER_DAY;
  const i = partOf(inDay);
  const end = START[i + 1] ?? TICKS_PER_DAY;
  return {
    phase: TIDE_PHASES[i]!,
    weekend: clockOf(tick).day >= 5,
    t: (inDay - START[i]!) / (end - START[i]!),
  };
}

/** The table row for a moment: the weekend has no rushes, so its daytime is one row; dawn and night stay. */
export function tideRow(tick: number): TideRow {
  const { phase, weekend } = tidePhase(tick);
  return weekend && (phase === 'am' || phase === 'mid' || phase === 'pm') ? 'weekend' : phase;
}

/** The part of the day holding `tick`: its first tick, and the first of the next. The tide row holds throughout. */
export function tideSpan(tick: number): { from: number; to: number } {
  const inDay = tick % TICKS_PER_DAY;
  const i = partOf(inDay);
  return { from: tick - inDay + START[i]!, to: tick - inDay + (START[i + 1] ?? TICKS_PER_DAY) };
}

/** A row in which some district sends more passengers than usual: a rush, for the HUD's dial (TIDES-003). */
export function busyRow(w: Readonly<World>, row: TideRow): boolean {
  if (!w.rules.tides || w.city.tideStrength === 0) return false;
  const f = (w.city.tides ?? DEFAULT_TIDES).spawn[row];
  return (f.others ?? 1) > 1 || Object.values(f.by ?? {}).some((x) => x > 1);
}

/** How much more (above 1) or less a symbol's stations send passengers (`spawn`) or draw them (`dest`) now. */
export function tideFactor(w: Readonly<World>, kind: 'spawn' | 'dest', symbol: Symbol, tick: number): number {
  if (!w.rules.tides) return 1;
  const f = (w.city.tides ?? DEFAULT_TIDES)[kind][tideRow(tick)];
  const x = f.by?.[symbol] ?? f.others ?? 1;
  const k = w.city.tideStrength ?? 1; // CITY-004: scales the distance from 1; untouched at 1, so old replays hold
  return k === 1 ? x : Math.max(0, 1 + (x - 1) * k);
}
