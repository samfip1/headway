// Daily Dispatch (DAILY-003), with the clock pinned: the menu's dot until today's daily is played, the best of
// several attempts kept, a new challenge at UTC midnight, and the streak counting the days in a row.
import type { Page } from '@playwright/test';
import type { World } from '../src/sim/types';
import { expect, openMenu, test } from './fixtures';

/** Ends the challenge run on screen: met when `won`, out of time otherwise. Test setup on the live world. */
async function finish(page: Page, won: boolean) {
  await page.waitForFunction(() => window.__hw?.game);
  await page.evaluate((won) => {
    const hw = window.__hw!;
    hw.stepTicks!(60);
    const w = hw.world!() as World;
    const o = w.rules.objective!;
    const week = 4200;
    if (!won) {
      w.tick = (o.kind === 'deliver' && o.withinWeeks ? o.withinWeeks : 40) * week - 1;
      if (o.kind !== 'deliver' || !o.withinWeeks) w.stations[0]!.crowd = 1; // no deadline: lose it to crowding
      w.stations[0]!.waiting.length = 0;
      for (let i = 0; i < 40; i++)
        w.stations[0]!.waiting.push({ id: 9000 + i, dest: 'off', origin: 1, bornTick: 0 });
    } else if (o.kind === 'deliver') w.stats.delivered = o.n;
    else if (o.kind === 'survive') w.tick = o.weeks * week - 1;
    else {
      w.stations[0]!.interchange = true;
      w.calm = o.minutes * 60 * 30;
    }
    hw.stepTicks!(1);
  }, won);
  const end = page.getByRole('dialog', { name: /^(Challenge complete|Out of time|.* couldn't cope)\.$/ });
  await expect(end).toBeVisible();
  return end;
}

test('the dot, the best attempt, a new daily at UTC midnight, and the streak', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-08T23:58:00Z'));
  await openMenu(page);
  await page.getByRole('button', { name: 'Daily Dispatch, not played today' }).click();
  const today = page.getByRole('region', { name: 'Today' });
  await expect(today).toContainText('Deliver 350 passengers within 10 weeks.');
  await expect(today).toContainText('Not played yet');
  await expect(page.getByRole('region', { name: 'This week' })).toContainText(
    'Keep every interchange below capacity for 25 minutes.',
  );
  await expect(page.getByText('No streak yet')).toBeVisible();

  // Won, then lost: the win is the best
  await today.getByRole('button', { name: 'Play' }).click();
  await (await finish(page, true)).getByRole('button', { name: 'Play again' }).click();
  await (await finish(page, false)).getByRole('button', { name: 'Menu' }).click();
  await expect(page.getByRole('button', { name: 'Daily Dispatch', exact: true })).toBeVisible(); // no dot
  await page.getByRole('button', { name: 'Daily Dispatch', exact: true }).click();
  await expect(today).toContainText('DoneBest: 350 / 350 delivered by week 10');
  await expect(today).toContainText('2 tries');
  await expect(page.getByText('1 day in a row')).toBeVisible();

  // Past midnight UTC: a new daily, not played, and yesterday still counts towards the streak
  await page.clock.setFixedTime(new Date('2026-12-09T00:00:05Z'));
  await page.reload();
  await expect(today).not.toContainText('Deliver 350 passengers within 10 weeks.');
  await expect(today).toContainText('Not played yet');
  await expect(page.getByText('1 day in a row')).toBeVisible();
  await today.getByRole('button', { name: 'Play' }).click();
  await (await finish(page, true)).getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Daily Dispatch', exact: true }).click();
  await expect(page.getByText('2 days in a row')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'played' })).toHaveCount(14);
  await expect(page.getByRole('listitem').filter({ hasText: /: played$/ })).toHaveCount(2);
});

test('a shared daily link opens that day’s challenge', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T12:00:00Z'));
  await page.goto('/?daily=2026-12-08');
  await page.waitForFunction(() => window.__hw?.ready);
  const card = page.getByRole('dialog', { name: /^Play the daily for (8 December|December 8)\?$/ }); // in the browser's locale;
  await expect(card).toContainText('Verrow: Deliver 350 passengers within 10 weeks.');
  await card.getByRole('button', { name: 'Play' }).click();
  await page.waitForFunction(() => window.__hw?.game);
  expect(await page.evaluate(() => (window.__hw!.world!() as World).seed)).toBe(302132881);
  await expect(page.locator('[data-hud]').getByText('0 / 350 delivered by week 10')).toBeVisible();
});
