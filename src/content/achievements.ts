// Achievements (PROG-007): data, each with a pure check on what a run has done so far. `features/achievements.ts`
// keeps the tally, runs the checks and stores what's been earned. Zen earns none: nothing there is scarce.
import { CITIES } from '@/content/cities';
import type { ModeId } from '@/sim/modes';
import { TICKS_PER_WEEK } from '@/sim/clock';
import type { Records } from '@/persist/records';
import type { Id, Symbol, World } from '@/sim/types';

/** What the events of this run said, as far as the checks need (features/achievements.ts keeps it). */
export interface Tally {
  /** Passengers delivered in the night part of the day, with Living City on. */
  night: number;
  /** Rushes in a row, from week 5, without a crowding warning. */
  cleanRushes: number;
  /** The most lines on the map at once. */
  mostLines: number;
  /** A station's timer passed 80 % and drained back to 0. */
  closeCall: boolean;
  // Bookkeeping for the above
  part: { from: number; to: number; rush: boolean; warned: boolean };
  hot: Id[];
}

export interface AchievementCtx {
  world: Readonly<World>;
  mode: ModeId;
  /** As stored: at game over, with this game counted. */
  records: Records;
  tally: Tally;
  /** Daily dispatches finished on consecutive days, this one included; 0 when this run isn't one. */
  streak: number;
}

export interface Achievement {
  id: string;
  title: string;
  description: string;
  icon: Symbol;
  /** Shown as "???" until earned. */
  secret?: true;
  check(ctx: AchievementCtx): boolean;
  /** How close the stored records come, for a progress bar (UI-020): [so far, needed]. */
  progress?: (records: Records) => [number, number];
}

const delivered = (c: AchievementCtx) => c.world.stats.delivered;
/** The most delivered in one game, as far as the records know (a challenge's run isn't a best). */
const bestGame = (r: Records) => Math.max(0, ...Object.values(r.best));
const playedIn = (r: Records, id: string) => Object.keys(r.best).some((k) => k.startsWith(`${id}/`));

export const ACHIEVEMENTS: readonly Achievement[] = [
  {
    id: 'first-commute',
    title: 'First Commute',
    description: 'Deliver your first passenger.',
    icon: 'res',
    check: (c) => delivered(c) >= 1,
  },
  {
    id: 'five-hundred',
    title: 'Five Hundred',
    description: 'Deliver 500 passengers in one game.',
    icon: 'off',
    check: (c) => delivered(c) >= 500,
    progress: (r) => [Math.min(bestGame(r), 500), 500],
  },
  {
    id: 'one-thousand',
    title: 'One Thousand',
    description: 'Deliver 1,000 passengers in one game.',
    icon: 'ret',
    check: (c) => delivered(c) >= 1000,
    progress: (r) => [Math.min(bestGame(r), 1000), 1000],
  },
  {
    id: 'fifteen-weeks',
    title: 'Fifteen Weeks',
    description: 'Keep one game running for 15 weeks.',
    icon: 'hos',
    check: (c) => c.world.tick >= 15 * TICKS_PER_WEEK,
    progress: (r) => [Math.min(Math.floor(r.longestWeeks), 15), 15],
  },
  {
    id: 'six-lines',
    title: 'Six Lines',
    description: 'Run six lines at once.',
    icon: 'uni',
    check: (c) => c.world.lines.length >= 6,
  },
  {
    id: 'loop-line',
    title: 'Loop Line',
    description: 'Close a line into a loop.',
    icon: 'prk',
    check: (c) => c.world.lines.some((l) => l.loop),
  },
  {
    id: 'island-hopper',
    title: 'Island Hopper',
    description: 'Have five bridges or tunnels in use at once.',
    icon: 'hbr',
    check: (c) => c.world.inv.owned.crossings - c.world.inv.crossings >= 5,
  },
  {
    id: 'change-here',
    title: 'Change Here',
    description: 'Have 100 passengers change lines in one game.',
    icon: 'sta',
    check: (c) => c.world.stats.transfers >= 100,
  },
  {
    id: 'two-lines-only',
    title: 'Two Lines Only',
    description: 'Deliver 500 passengers in one game without ever running more than two lines.',
    icon: 'air',
    check: (c) => delivered(c) >= 500 && c.tally.mostLines <= 2,
  },
  {
    id: 'rush-hour-hero',
    title: 'Rush Hour Hero',
    description:
      'With Living City on, get through three rushes in a row without a crowding warning, from week 5.',
    icon: 'res',
    check: (c) => c.tally.cleanRushes >= 3,
  },
  {
    id: 'night-owl',
    title: 'Night Owl',
    description: 'With Living City on, deliver 100 passengers at night in one game.',
    icon: 'sta',
    check: (c) => c.tally.night >= 100,
  },
  {
    id: 'every-city',
    title: 'Every City',
    description: 'Deliver passengers in every city.',
    icon: 'prk',
    check: (c) => Object.keys(CITIES).every((id) => playedIn(c.records, id)),
    progress: (r) => [Object.keys(CITIES).filter((id) => playedIn(r, id)).length, Object.keys(CITIES).length],
  },
  {
    id: 'seven-in-a-row',
    title: 'Seven in a Row',
    description: 'Finish the daily dispatch seven days running.',
    icon: 'uni',
    check: (c) => c.streak >= 7,
  },
  {
    id: 'close-call',
    title: 'Close Call',
    description: "Let a station's timer pass 80 % and still clear it.",
    icon: 'hos',
    secret: true,
    check: (c) => c.tally.closeCall,
  },
  {
    id: 'long-way-round',
    title: 'The Long Way Round',
    description: 'Run a line with 20 stops.',
    icon: 'hbr',
    secret: true,
    check: (c) => c.world.lines.some((l) => l.stops.length >= 20),
  },
];
