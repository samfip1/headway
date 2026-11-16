// The replay viewer (REPLAY-004): a finished game opens from the library and plays. Scrubbing lands on the world a
// straight run reaches at that tick, the keys step through it, it's smooth at 16×, and a replay from another build
// is marked. Its markers go where things happened and outline them; Breakdown, from the viewer or from game over,
// opens the last 2 minutes with the failing station outlined (REPLAY-005).
import type { Page } from '@playwright/test';
import type { ReplayFile } from '../src/features/replay/format';
import { runReplay } from '../src/features/replay/runner';
import type { StoredReplay } from '../src/persist/replays';
import { hashWorld } from '../src/sim/hash';
import { expect, finishGame, openMenu, test } from './fixtures';

const selected = (page: Page) => page.evaluate(() => window.__hw!.view!.selected);
const tick = (page: Page) => page.evaluate(() => (window.__hw!.world!() as { tick: number }).tick);
const slider = (page: Page) => page.getByRole('slider', { name: 'Replay time' });

/** Finishes a game, opens it from the library and pauses it. Returns the file. */
async function watch(page: Page) {
  await openMenu(page);
  await finishGame(page);
  await page.getByRole('button', { name: 'Replays' }).click();
  await page.getByRole('button', { name: /^Watch / }).click();
  await expect(page.getByRole('heading', { name: /^Replay · Verrow · / })).toBeVisible();
  await page.waitForFunction(() => window.__hw?.game);
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  const [stored] = await page.evaluate(() => window.__hw!.idb.list<StoredReplay>('replays'));
  return stored!.value.replay;
}

const hashAt = (file: ReplayFile, t: number) => hashWorld(runReplay(file, { until: t }));

test('scrubbing to the middle lands on the straight run’s world at that tick', async ({ page }) => {
  const file = await watch(page);
  const mid = Math.round(file.summary.ticks / 2 / 30) * 30;
  await slider(page).fill(String(mid));
  await expect.poll(() => tick(page)).toBe(mid);
  expect(await page.evaluate(() => window.__hw!.hash!())).toBe(hashAt(file, mid));
  await expect(slider(page)).toHaveAttribute('aria-valuetext', /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), Week \d+$/);
  // Played on from there, it still ends where the game did
  await page.getByRole('combobox', { name: 'Speed' }).selectOption('16');
  await page.getByRole('button', { name: 'Play' }).click();
  await expect.poll(() => tick(page), { timeout: 30_000 }).toBe(file.summary.ticks);
  expect(await page.evaluate(() => window.__hw!.hash!())).toBe(file.finalHash);
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await expect(page.getByText('May not match the game')).toHaveCount(0);
});

test('keys: a day, a week, the ends, and Space', async ({ page }) => {
  const file = await watch(page);
  await page.keyboard.press('Home');
  await expect.poll(() => tick(page)).toBe(0);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => tick(page)).toBe(600);
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => tick(page)).toBe(600 + 4200);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => tick(page)).toBe(4200);
  expect(await page.evaluate(() => window.__hw!.hash!())).toBe(hashAt(file, 4200));
  await page.keyboard.press('End');
  await expect.poll(() => tick(page)).toBe(file.summary.ticks);
  await page.keyboard.press('Home');
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect.poll(() => tick(page)).toBeGreaterThan(0);
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
});

test('smooth at 16×', async ({ page }, info) => {
  test.skip(info.project.name !== 'chrome-desktop', 'frame timing measured once, on the desktop');
  await watch(page);
  await page.keyboard.press('Home');
  await page.getByRole('combobox', { name: 'Speed' }).selectOption('16');
  const t0 = await tick(page);
  await page.getByRole('button', { name: 'Play' }).click();
  const frames = await page.evaluate(
    () =>
      new Promise<number[]>((done) => {
        const out: number[] = [];
        let last = performance.now();
        const start = last;
        requestAnimationFrame(function f(now) {
          out.push(now - last);
          last = now;
          if (now - start < 2000) requestAnimationFrame(f);
          else done(out);
        });
      }),
  );
  const ticks = (await tick(page)) - t0;
  const sorted = frames.slice(1).sort((a, b) => a - b);
  const p95 = sorted[Math.floor(sorted.length * 0.95)]!;
  console.log(`16×: ${frames.length} frames in 2 s, p95 ${p95.toFixed(1)} ms, ${ticks} ticks`);
  expect(frames.length).toBeGreaterThanOrEqual(110); // 55 fps or better
  expect(p95).toBeLessThan(20);
  expect(ticks).toBeGreaterThan(16 * 30 * 2 * 0.8); // the game time keeps up
});

test('a replay from another build is marked; one that is gone says so', async ({ page }) => {
  await openMenu(page);
  await finishGame(page);
  await page.evaluate(async () => {
    const { key, value } = (await window.__hw!.idb.list<StoredReplay>('replays'))[0]!;
    await window.__hw!.idb.put(
      'replays',
      { ...value, replay: { ...value.replay, appVersion: '0.0.0-old' } },
      key,
    );
  });
  await page.getByRole('button', { name: 'Replays' }).click();
  await page.getByRole('button', { name: /^Watch / }).click();
  await expect(page.getByText('May not match the game')).toBeVisible();
  await page.evaluate(() => window.__hw!.idb.clear('replays'));
  await page.reload();
  await expect(page.getByRole('heading', { name: "This replay isn't here any more" })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('heading', { name: 'Replays', exact: true })).toBeVisible();
});

test('the game-over marker outlines the failing station; the arrows move between markers', async ({
  page,
}) => {
  const file = await watch(page);
  const events = page.getByRole('toolbar', { name: 'Events' });
  const over = events.getByRole('button', { name: / couldn't cope$/ });
  await over.click();
  await expect.poll(() => tick(page)).toBe(file.summary.ticks);
  expect(await selected(page)).toBe(file.summary.cause);
  await expect(over).toHaveAttribute('tabindex', '0');

  await page.keyboard.press('ArrowLeft'); // to the marker before, not a day back
  await expect.poll(() => tick(page)).toBe(file.summary.ticks);
  const before = events.locator(':focus');
  await expect(before).not.toHaveAccessibleName(/ couldn't cope$/);
  await page.keyboard.press('Enter');
  await expect.poll(() => tick(page)).toBeLessThan(file.summary.ticks);
});

test('Breakdown goes to the last 2 minutes and shows the queue that broke', async ({ page }) => {
  const file = await watch(page);
  await page.getByRole('button', { name: 'Breakdown' }).click();
  const panel = page.getByRole('region', { name: 'Breakdown' });
  await expect(panel).toContainText(/ couldn't cope\./);
  await expect(panel).toContainText(/Waiting there over the last 2 minutes: up to \d+, with room for \d+\./);
  expect(await tick(page)).toBeGreaterThanOrEqual(file.summary.ticks - 3600);
  expect(await selected(page)).toBe(file.summary.cause);
  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(panel).toHaveCount(0);
});

test('Watch replay on game over opens that run at its Breakdown', async ({ page }) => {
  await openMenu(page);
  await finishGame(page, 'Watch replay');
  await expect(page.getByRole('heading', { name: /^Replay · Verrow · / })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Breakdown' })).toBeVisible();
  const [stored] = await page.evaluate(() => window.__hw!.idb.list<StoredReplay>('replays'));
  const file = stored!.value.replay;
  expect(await tick(page)).toBeGreaterThanOrEqual(file.summary.ticks - 3600);
  expect(await selected(page)).toBe(file.summary.cause);
  await page.getByRole('button', { name: 'Back' }).click(); // to the menu, not a new game
  await expect(page.getByRole('button', { name: 'Replays' })).toBeVisible();
});
