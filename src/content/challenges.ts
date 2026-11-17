// Daily Dispatch challenge templates (DAILY-001, product spec F4). Each is data: a title, its parameters as ranges
// from easy to hard, the rules it lays over Classic, and a sentence saying what to do. The generator picks a template
// and its parameters from the day's seed, the daily from the easier half of each range and the weekly from the harder.
// Parameters are whole numbers, so a challenge comes out the same on every device.
import type { CityConfig, ModeRules } from '@/sim/types';

/** From `easy` to `hard` (either way round) in steps of `step`. */
export interface ParamRange {
  easy: number;
  hard: number;
  step: number;
}
export type Params = Readonly<Record<string, number>>;

export interface ChallengeTemplate {
  id: string;
  title: string;
  params: Readonly<Record<string, ParamRange>>;
  rules: (p: Params) => Partial<ModeRules>;
  describe: (p: Params, city: CityConfig) => string;
}

export const CHALLENGES: readonly ChallengeTemplate[] = [
  {
    id: 'twoLines',
    title: 'Two lines',
    params: { n: { easy: 150, hard: 400, step: 50 } },
    rules: (p) => ({ lineCap: 2, objective: { kind: 'deliver', n: p.n! } }),
    describe: (p) => `Only two lines. Deliver ${p.n} passengers.`,
  },
  {
    id: 'deliver',
    title: 'Deliver',
    params: { n: { easy: 300, hard: 800, step: 50 }, weeks: { easy: 10, hard: 6, step: 1 } },
    rules: (p) => ({ objective: { kind: 'deliver', n: p.n!, withinWeeks: p.weeks! } }),
    describe: (p) => `Deliver ${p.n} passengers within ${p.weeks} weeks.`,
  },
  {
    id: 'survive',
    title: 'Survive',
    params: { weeks: { easy: 8, hard: 14, step: 1 } },
    rules: (p) => ({ objective: { kind: 'survive', weeks: p.weeks! } }),
    describe: (p) => `Keep the network running for ${p.weeks} weeks.`,
  },
  {
    id: 'interchangeKeeper',
    title: 'Interchange keeper',
    params: { minutes: { easy: 10, hard: 25, step: 5 } },
    rules: (p) => ({ objective: { kind: 'calmInterchanges', minutes: p.minutes! } }),
    describe: (p) => `Keep every interchange below capacity for ${p.minutes} minutes.`,
  },
  {
    id: 'rushSurge',
    title: 'Rush surge',
    // tenths: 13 is 1.3× the passengers
    params: { surge: { easy: 13, hard: 16, step: 1 }, weeks: { easy: 6, hard: 10, step: 1 } },
    rules: (p) => ({ demandScale: p.surge! / 10, objective: { kind: 'survive', weeks: p.weeks! } }),
    describe: (p) => `Passengers come ${p.surge! / 10}× as often. Survive ${p.weeks} weeks.`,
  },
  {
    id: 'noCrossings',
    title: 'No crossings',
    params: { n: { easy: 200, hard: 500, step: 50 } },
    rules: (p) => ({ startCrossings: 0, objective: { kind: 'deliver', n: p.n! } }),
    describe: (p, city) =>
      `Start with no ${city.crossingSkin === 'bridge' ? 'bridges' : 'tunnels'}. Deliver ${p.n} passengers.`,
  },
];
