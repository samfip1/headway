// TEST-003: the balance harness's games (scripts/simulate.ts). The bot itself is src/sim/bot.ts, which City Select
// also plays for its previews.
import { CITIES } from '../src/content/cities/index.ts';
import { DEMO } from '../src/content/demo.ts';
import { playUntil } from '../src/sim/bot.ts';
import { TICKS_PER_DAY, TICKS_PER_WEEK } from '../src/sim/clock.ts';
import { runEnded } from '../src/sim/progression.ts';
import { rulesFor } from '../src/sim/modes.ts';
import type { Command } from '../src/sim/types.ts';
import { createWorld } from '../src/sim/world.ts';

export { decide } from '../src/sim/bot.ts';
export const MAX_WEEKS = 30;

export interface Run {
  seed: number;
  weeks: number; // survived, capped at MAX_WEEKS
  score: number; // passengers delivered
  sent: number;
  rejected: number;
  peakSd: number; // spread of each day's worst crowding timer (TIDES-004)
}

/** Ticks between looks at the crowding timers: the bot's game is the same whichever way playUntil is cut up. */
const SAMPLE = 10;

/** One game: Classic rules on `city`, played by the bot until game over or MAX_WEEKS. */
export function play(seed: number, city: string, tides = false, maxWeeks = MAX_WEEKS): Run {
  const config = CITIES[city];
  if (!config) throw new Error(`No city "${city}". Try: ${Object.keys(CITIES).join(', ')}`);
  const w = createWorld(seed, config, rulesFor('classic', { tides }));
  const end = maxWeeks * TICKS_PER_WEEK;
  const peaks: number[] = [];
  let sent = 0;
  let rejected = 0;
  while (!runEnded(w) && w.tick < end) {
    const r = playUntil(w, Math.min(end, w.tick + SAMPLE));
    sent += r.sent;
    rejected += r.rejected;
    const day = Math.floor((w.tick - 1) / TICKS_PER_DAY);
    peaks[day] = Math.max(peaks[day] ?? 0, ...w.stations.map((s) => s.crowd));
  }
  const mean = peaks.reduce((a, b) => a + b, 0) / peaks.length;
  const peakSd = Math.sqrt(peaks.reduce((a, b) => a + (b - mean) * (b - mean), 0) / peaks.length);
  return { seed, weeks: w.tick / TICKS_PER_WEEK, score: w.stats.delivered, sent, rejected, peakSd };
}

const round2 = (x: number) => Math.round(x * 100) / 100;
/** Nearest-rank percentile. */
const pct = (sorted: number[], p: number) => sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)]!;
const spread = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return { p10: round2(pct(s, 10)), p50: round2(pct(s, 50)), p90: round2(pct(s, 90)) };
};

export interface Report {
  city: string;
  tides: boolean;
  seeds: number;
  weeks: { p10: number; p50: number; p90: number };
  score: { p10: number; p50: number; p90: number };
  peakSd: { p10: number; p50: number; p90: number };
  survived: number; // runs that reached MAX_WEEKS
  histogram: number[]; // runs by whole weeks survived: index = week, the last is the cap
  rejected: number; // share of sent commands refused, 0..1
  runs: Run[];
}

export function summarize(city: string, tides: boolean, runs: Run[]): Report {
  const histogram = Array.from({ length: MAX_WEEKS + 1 }, () => 0);
  for (const r of runs) histogram[Math.floor(r.weeks)]!++;
  const sent = runs.reduce((n, r) => n + r.sent, 0);
  return {
    city,
    tides,
    seeds: runs.length,
    weeks: spread(runs.map((r) => r.weeks)),
    score: spread(runs.map((r) => r.score)),
    peakSd: spread(runs.map((r) => r.peakSd)),
    survived: runs.filter((r) => r.weeks >= MAX_WEEKS).length,
    histogram,
    rejected: sent ? runs.reduce((n, r) => n + r.rejected, 0) / sent : 0,
    runs: runs.map((r) => ({ ...r, weeks: round2(r.weeks) })),
  };
}

/** The menu demo (D-90): the bot plays `city` on `seed` under DEMO.rules to DEMO.end, and every command is kept. */
export function recordDemo(seed: number, city: string) {
  const w = createWorld(seed, CITIES[city]!, DEMO.rules);
  const commands: { tick: number; cmd: Command }[] = [];
  const { rejected } = playUntil(w, DEMO.end, commands);
  const onLine = new Set(w.lines.flatMap((l) => l.stops));
  return {
    seed,
    city,
    commands,
    rejected,
    lines: w.lines.length,
    connected: w.stations.every((s) => onLine.has(s.id)),
    crowdSeconds: Object.values(w.stats.stations).reduce((n, s) => n + s.crowdSeconds, 0),
  };
}
