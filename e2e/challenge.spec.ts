// A challenge run (DAILY-002), opened as the Daily Dispatch screen will open it (`{challenge: 'daily'}`) on a fixed
// date: the HUD shows the objective's progress, meeting it wins the run with its own ending, and Play again is the
// same challenge on the same seed.
import type { World } from '../src/sim/types';
import { expect, openMenu, scan, test } from './fixtures';

test('the daily: progress on the HUD, a win at the target, and the same seed again', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-08T12:00:00Z')); // Verrow: deliver 350 within 10 weeks
  await openMenu(page);
  await page.evaluate(() => history.replaceState({ screen: 'game', params: { challenge: 'daily' } }, ''));
  await page.reload();
  await page.waitForFunction(() => window.__hw?.game);
  const hud = page.locator('[data-hud]');
  await expect(hud.getByText('0 / 350 delivered by week 10')).toBeVisible();
  await scan(page, 'daily challenge HUD');
  const world = () => page.evaluate(() => window.__hw!.world!() as World);
  expect(await world()).toMatchObject({ seed: 302132881, cityId: 'verrow' });

  await page.evaluate(() => {
    const hw = window.__hw!;
    (hw.world!() as World).stats.delivered = 349; // test setup only: the live world
    hw.stepTicks!(1);
  });
  await expect(hud.getByText('349 / 350 delivered by week 10')).toBeVisible();
  await page.evaluate(() => {
    const hw = window.__hw!;
    (hw.world!() as World).stats.delivered = 350;
    hw.stepTicks!(1);
  });
  const won = page.getByRole('dialog', { name: 'Challenge complete.' });
  await expect(won).toBeVisible();
  await scan(page, 'challenge complete');
  await expect(won).toContainText('350 / 350 delivered by week 10');
  expect((await world()).status).toBe('won');

  await won.getByRole('button', { name: 'Play again' }).click();
  await expect(hud.getByText('0 / 350 delivered by week 10')).toBeVisible();
  expect(await world()).toMatchObject({ seed: 302132881, status: 'running' });
});
