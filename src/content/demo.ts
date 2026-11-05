// The main menu's attract demo (UI-012): a fixed city, seed and command list, played by the real engine behind the
// menu. The commands are a log in the game's own `{tick, cmd}` form. Each is applied when the world reaches its
// tick. They are the balance bot's (src/sim/bot.ts), recorded by `node scripts/simulate.ts --demo` (D-90, D-104), and
// demo.test.ts checks that every one is still accepted. After a balance change, re-record and paste them here.
import { TICKS_PER_WEEK } from '@/sim/clock';
import { rulesFor } from '@/sim/modes';
import type { Command, ModeRules } from '@/sim/types';

export const DEMO: {
  cityId: string;
  seed: number;
  rules: ModeRules;
  /** Where the menu starts it, and where it goes back to at `end` (week 4). */
  from: number;
  end: number;
  commands: readonly { tick: number; cmd: Command }[];
} = {
  cityId: 'verrow',
  seed: 1,
  rules: rulesFor('classic', { gameOver: false, tides: false }), // recorded before the tides moved passengers (D-128)
  from: TICKS_PER_WEEK,
  end: 3 * TICKS_PER_WEEK,
  commands: [
    { tick: 15, cmd: { t: 'line.create', stops: [3, 1] } },
    { tick: 15, cmd: { t: 'line.create', stops: [3, 2] } },
    { tick: 1125, cmd: { t: 'line.create', stops: [2, 11] } },
    { tick: 2100, cmd: { t: 'line.extend', line: 6, end: 'tail', stop: 18 } },
    { tick: 3150, cmd: { t: 'line.extend', line: 12, end: 'head', stop: 24 } },
    { tick: 4200, cmd: { t: 'upgrade.choose', pick: 0 } },
    { tick: 4200, cmd: { t: 'train.add', line: 6, near: 18 } },
    { tick: 4200, cmd: { t: 'interchange.place', station: 18 } },
    { tick: 4335, cmd: { t: 'line.extend', line: 12, end: 'tail', stop: 34 } },
    { tick: 5145, cmd: { t: 'line.extend', line: 4, end: 'head', stop: 41 } },
    { tick: 5955, cmd: { t: 'line.extend', line: 6, end: 'tail', stop: 49 } },
    { tick: 6915, cmd: { t: 'line.extend', line: 12, end: 'head', stop: 60 } },
    { tick: 7905, cmd: { t: 'line.extend', line: 6, end: 'head', stop: 72 } },
    { tick: 8400, cmd: { t: 'upgrade.choose', pick: 1 } },
    { tick: 8400, cmd: { t: 'train.add', line: 4, near: 41 } },
    { tick: 8400, cmd: { t: 'car.add', train: 13 } },
    { tick: 8910, cmd: { t: 'line.extend', line: 12, end: 'head', stop: 85 } },
    { tick: 9945, cmd: { t: 'line.extend', line: 6, end: 'head', stop: 102 } },
    { tick: 10800, cmd: { t: 'line.extend', line: 6, end: 'head', stop: 117 } },
    { tick: 11565, cmd: { t: 'line.extend', line: 6, end: 'head', stop: 131 } },
    { tick: 12420, cmd: { t: 'line.extend', line: 4, end: 'tail', stop: 148 } },
  ],
};
