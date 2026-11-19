// Endless (MODE-003): picked in City Select. Nobody loses: an overflowing station's excess give up and the HUD counts
// them, an upgrade comes after 150 deliveries, and End run in the pause menu leads to the summary.
import type { World } from '../src/sim/types';
import { expect, openMenu, test } from './fixtures';

test('Endless: passengers give up instead of game over, offers come with deliveries, and End run ends it', async ({
  page,
}) => {
  await openMenu(page);
  await page.getByRole('button', { name: 'New game' }).click();
  await page.getByLabel('Mode').selectOption('endless');
  await page.getByRole('button', { name: 'Start Verrow' }).click();
  await page.waitForFunction(() => window.__hw?.game);
  const hud = page.locator('[data-hud]');
  await expect(hud.getByText('0 lost', { exact: true })).toBeVisible();
  await expect(hud.getByText('100\u00a0%', { exact: true })).toBeVisible();

  // No lines at all for 8 weeks: stations overflow, people give up, and the game goes on
  const after = await page.evaluate(() => {
    const hw = window.__hw!;
    for (let i = 0; i < 160; i++) {
      const w = hw.world!() as World;
      if (w.status === 'awaitingUpgrade') hw.queue!({ t: 'upgrade.choose', pick: 0 });
      hw.stepTicks!(300);
    }
    const w = hw.world!() as World;
    return { status: w.status, lost: w.stats.lost };
  });
  expect(after.status).toBe('running');
  expect(after.lost).toBeGreaterThan(0);
  // The game runs on while the test looks, so the HUD may show a few more by now
  const lost = hud.getByText(/^[\d,]+ lost$/);
  await expect(lost).toBeVisible();
  expect(Number((await lost.textContent())!.replace(/\D/g, ''))).toBeGreaterThanOrEqual(after.lost);
  await expect(hud.getByText('0\u00a0%', { exact: true })).toBeVisible(); // no lines, so nobody delivered

  // 150 delivered: an upgrade, named by the deliveries rather than the week
  await page.evaluate(() => {
    const hw = window.__hw!;
    (hw.world!() as World).stats.delivered = 150; // test setup only: the live world
    hw.stepTicks!(1);
  });
  const pick = page.getByRole('dialog', { name: '150 delivered' });
  await expect(pick).toBeVisible();
  await page.keyboard.press('1');
  await expect(pick).toBeHidden();

  // End run, from the pause menu, asks first
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('button', { name: 'End run' }).click();
  await page.getByRole('dialog', { name: 'End this run?' }).getByRole('button', { name: 'End run' }).click();
  const summary = page.getByRole('dialog', { name: 'Run ended.' });
  await expect(summary).toBeVisible();
  await expect(summary).toContainText('gave up waiting');
  expect(((await page.evaluate(() => window.__hw!.world!())) as World).over?.cause).toBeNull();

  // Its replay opens at the start: there's no breakdown to show
  await summary.getByRole('button', { name: 'Watch replay' }).click();
  await expect(page.getByRole('heading', { name: 'Replay' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Breakdown' })).toHaveCount(0);
});
