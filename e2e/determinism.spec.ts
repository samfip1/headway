// Replays play out the same in every browser as in Node (REPLAY-002): the 20 bot games of
// src/features/replay/determinism.test.ts are played in Node, replayed in the page, and hashed there.
import { CITIES } from '@/content/cities';
import { replayOf, type ReplayFile } from '@/features/replay/format';
import { firstDivergence, traceReplay } from '@/features/replay/runner';
import { playUntil } from '@/sim/bot';
import { TICKS_PER_WEEK } from '@/sim/clock';
import { rulesFor } from '@/sim/modes';
import type { Command } from '@/sim/types';
import { createWorld } from '@/sim/world';
import { expect, openMenu, test } from './fixtures';

// replayOf stamps the build's version, which Vite puts in; Playwright runs this file without Vite.
Object.assign(globalThis, { __APP_VERSION__: 'e2e' });

/** A bot game played to game over in Node: odd seeds in Verrow, even ones in Port Calla. */
function botReplay(seed: number): ReplayFile {
  const world = createWorld(seed, CITIES[seed % 2 ? 'verrow' : 'port-calla']!, rulesFor('classic'));
  const log: { tick: number; cmd: Command }[] = [];
  playUntil(world, 40 * TICKS_PER_WEEK, log);
  return replayOf({ world, log })!;
}

test('20 replays end on the same hashes in this browser as in Node', async ({ page, isMobile }) => {
  test.skip(isMobile, 'same engines as the desktop projects');
  const files = Array.from({ length: 20 }, (_, i) => botReplay(i + 1));
  await openMenu(page);
  const hashes = await page.evaluate(
    (files) => Promise.all(files.map((f) => window.__hw!.replayHash(f))),
    files,
  );
  // Only a mismatch pays for tracing every tick, on both sides.
  const parted: string[] = [];
  for (const [i, f] of files.entries())
    if (hashes[i] !== f.finalHash) {
      const there = await page.evaluate((f) => window.__hw!.replayTrace(f), f);
      parted.push(`seed ${f.seed} leaves Node's run at tick ${firstDivergence(traceReplay(f), there)}`);
    }
  expect(parted).toEqual([]);
  expect(hashes).toEqual(files.map((f) => f.finalHash));
});
