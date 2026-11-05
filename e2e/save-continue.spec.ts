// Save and Continue (PERSIST-003): the run is saved at each week's end, when the page is hidden or left, and on quit.
// Continue (and a reload) carries on with the same world, paused. Game over clears the save.
import type { Page } from '@playwright/test';
import { expect, openGame, scan, test } from './fixtures';

type G = { paused: boolean; pause(): void; resume(): void };
type W = { tick: number; status: string };
const state = (page: Page) =>
  page.evaluate(() => {
    const hw = window.__hw!;
    return { hash: hw.hash!(), tick: (hw.world!() as W).tick, paused: (hw.game as G).paused };
  });
const saved = (page: Page) => page.evaluate(() => window.__hw!.idb.get('saves', 'continue'));

/** Into week 2: the first week runs out (overcrowding off, as Zen has it), the first card is taken, and a day passes. */
async function weekTwo(page: Page) {
  await openGame(page);
  await page.evaluate(() => {
    const hw = window.__hw!;
    (hw.world!() as { rules: { overflow: string } }).rules.overflow = 'ignore';
    hw.stepTicks!(7 * 600);
  });
  await page.keyboard.press('1');
  await expect(page.getByRole('dialog', { name: 'Week 1 complete' })).toBeHidden();
  await page.evaluate(() => {
    (window.__hw!.game as G).pause();
    window.__hw!.stepTicks!(600);
  });
  return state(page);
}

test('a reload carries on with the same world, paused', async ({ page }) => {
  const before = await weekTwo(page);
  await page.reload(); // saved as the page goes: the week-end save is a day old
  await page.waitForFunction(() => window.__hw?.game);
  expect(await state(page)).toEqual(before);
  await expect(page.getByText('Tue, Week 2')).toBeVisible();
});

test('Quit saves; Continue shows the city, week and score, and carries on', async ({ page }) => {
  const before = await weekTwo(page);
  await page.keyboard.press('Escape');
  const paused = page.getByRole('dialog', { name: 'Paused' });
  await expect(paused.getByRole('button', { name: 'Quit to menu' })).toHaveAccessibleDescription(
    'Your progress is saved.',
  );
  await paused.getByRole('button', { name: 'Quit to menu' }).click();
  const delivered = ((await page.evaluate(() => window.__hw!.idb.get('saves', 'continue'))) as {
    world: { stats: { delivered: number } };
  })!.world.stats.delivered;
  await scan(page, 'main menu with Continue');
  await page.getByRole('button', { name: `Continue, Verrow, week 2, ${delivered} delivered` }).click();
  await page.waitForFunction(() => window.__hw?.game);
  expect(await state(page)).toEqual(before);
});

test('game over clears the save and counts the game in the records (PERSIST-004)', async ({ page }) => {
  await openGame(page);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Quit to menu' }).click();
  await expect.poll(() => saved(page)).toBeTruthy();
  await page.getByRole('button', { name: /^Continue/ }).click();
  await page.waitForFunction(() => window.__hw?.game);
  const end = await page.evaluate(() => {
    const hw = window.__hw!;
    const w = () => hw.world!() as W & { stats: { delivered: number } };
    for (let i = 0; i < 200 && w().status !== 'over'; i++) {
      if (w().status === 'awaitingUpgrade') hw.queue!({ t: 'upgrade.choose', pick: 0 });
      hw.stepTicks!(600);
    }
    return { status: w().status, tick: w().tick, delivered: w().stats.delivered };
  });
  expect(end.status).toBe('over');
  await expect.poll(() => saved(page)).toBeUndefined();
  await page.reload(); // leaving a finished game doesn't save it again
  await page.waitForFunction(() => window.__hw?.ready);
  expect(await saved(page)).toBeUndefined();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('hw.records.v1')!))).toEqual({
    v: 1,
    best: end.delivered ? { 'verrow/classic': end.delivered } : {},
    played: 1,
    delivered: end.delivered,
    longestWeeks: end.tick / 4200,
    unlocked: [],
  });
});
