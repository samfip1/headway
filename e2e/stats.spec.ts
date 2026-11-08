// Stats (UI-017): the empty state before any game, and the totals and best score moving on after a forced game over.
import type { Page } from '@playwright/test';
import { expect, openGame, openMenu, test } from './fixtures';

/** A Stat's label and value, read together. */
const stat = (page: Page, label: string) => page.getByText(label, { exact: true }).locator('..');

test('before any game it says so and leads to City Select', async ({ page }) => {
  await openMenu(page);
  await page.getByRole('button', { name: 'Stats' }).click();
  await expect(page.getByRole('heading', { name: 'No games yet' })).toBeVisible();
  await expect(page.getByText('Play your first city to see stats here.')).toBeVisible();
  await expect(page.getByText('Games played')).toHaveCount(0);
  await page.getByRole('button', { name: 'Choose a city' }).click();
  await expect(page.getByRole('heading', { name: 'Choose a city' })).toBeVisible();
});

test('after a forced game over, the totals count it', async ({ page }) => {
  await openMenu(page);
  await page.evaluate(() =>
    localStorage.setItem(
      'hw.records.v1',
      JSON.stringify({ v: 1, best: {}, played: 2, delivered: 100, longestWeeks: 0.01, unlocked: [] }),
    ),
  );
  await openGame(page);
  const { score, tick } = await page.evaluate(() => {
    type W = { status: string; tick: number; stations: { id: number }[]; stats: { delivered: number } };
    const hw = window.__hw!;
    const w = () => hw.world!() as W;
    hw.stepTicks!(60);
    hw.queue!({
      t: 'line.create',
      stops: w()
        .stations.slice(0, 3)
        .map((s) => s.id),
    });
    for (let i = 0; i < 400 && w().status !== 'over'; i++) {
      if (w().status === 'awaitingUpgrade') hw.queue!({ t: 'upgrade.choose', pick: 0 });
      hw.stepTicks!(150);
    }
    return { score: w().status === 'over' ? w().stats.delivered : -1, tick: w().tick };
  });
  expect(score).toBeGreaterThanOrEqual(0);
  await page
    .getByRole('dialog', { name: /couldn't cope\.$/ })
    .getByRole('button', { name: 'Menu' })
    .click();
  await page.getByRole('button', { name: 'Stats' }).click();
  await expect(stat(page, 'Games played')).toHaveText('Games played3');
  await expect(stat(page, 'Passengers delivered')).toHaveText(
    `Passengers delivered${(100 + score).toLocaleString('en-US')}`,
  );
  // Longer than the few minutes on record before it, and written as the game-over panel writes it.
  expect(tick).toBeGreaterThanOrEqual(600);
  const plural = (n: number, unit: string) => (n ? `${n} ${unit}${n === 1 ? '' : 's'}` : '');
  const run = [plural(Math.floor(tick / 4200), 'week'), plural(Math.floor((tick % 4200) / 600), 'day')];
  await expect(stat(page, 'Longest run')).toHaveText(`Longest run${run.filter(Boolean).join(' ')}`);
  const verrow = page.getByRole('listitem').filter({ hasText: 'Verrow' });
  await expect(verrow.getByRole('definition').first()).toHaveText(
    // Classic, then Endless
    score ? score.toLocaleString('en-US') : 'No score yet',
  );
});
