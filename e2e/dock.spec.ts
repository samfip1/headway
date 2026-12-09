// The resource dock (UI-009): counts follow the world, change with a bump, zeros are dimmed, and each item
// explains itself in a tooltip and in its popover.
import type { Page } from '@playwright/test';
import { expect, openGame, openPanel, scan, test } from './fixtures';

type W = { stations: { id: number }[]; inv: { locos: number } };

async function paused(page: Page) {
  await openGame(page);
  await page.evaluate(() => {
    const hw = window.__hw!;
    hw.stepTicks!(60);
    (hw.game as { pause(): void }).pause();
  });
  await openPanel(page, 'Stock');
}
const dock = (page: Page) => page.getByRole('group', { name: 'Stock' });

test('creating a line takes a locomotive, and the dock count drops by one with a bump', async ({ page }) => {
  await paused(page);
  const before = await page.evaluate(() => (window.__hw!.world!() as W).inv.locos);
  const locos = dock(page).getByRole('button', { name: `Locomotives, ${before}` });
  await expect(locos).toBeVisible();
  await expect(locos.locator('span')).not.toHaveClass(/animate-/); // no bump on first showing
  await page.evaluate(() => {
    const hw = window.__hw!;
    const [a, b] = (hw.world!() as W).stations;
    hw.queue!({ t: 'line.create', stops: [a!.id, b!.id] });
  });
  const after = dock(page).getByRole('button', { name: `Locomotives, ${before - 1}` });
  await expect(after).toBeVisible();
  await expect(after.locator('span')).toHaveClass(/animate-\[bump/);
  expect(await page.evaluate(() => (window.__hw!.world!() as W).inv.locos)).toBe(before - 1);
});

test('the crossing item is a bridge in a river city; empty stock is dimmed', async ({ page }) => {
  await paused(page);
  await expect(dock(page).getByRole('button', { name: /^Bridges, \d+$/ })).toBeVisible();
  const interchanges = dock(page).getByRole('button', { name: 'Interchanges, 0' });
  await expect(interchanges).toHaveClass(/text-text-3/);
  await expect(dock(page).getByRole('button', { name: /^Locomotives/ })).not.toHaveClass(/text-text-3/);
});

test('each item says what it does: a tooltip on focus, and a popover with the counts', async ({ page }) => {
  await paused(page);
  const cars = dock(page).getByRole('button', { name: /^Carriages, \d+$/ });
  await cars.focus();
  await page.keyboard.press('Shift+Tab'); // focus by keyboard,
  await page.keyboard.press('Tab'); // so it is :focus-visible
  await expect(cars).toBeFocused();
  await expect(page.getByRole('tooltip')).toHaveText('Adds 6 seats to a train, or makes one a bullet train');
  await expect(cars).toHaveAccessibleDescription('Adds 6 seats to a train, or makes one a bullet train');
  await scan(page, 'dock tooltip');
  await page.keyboard.press('Enter');
  const panel = page.getByRole('dialog', { name: 'Carriages' });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText(/\d+ free, \d+ in all/);
  await scan(page, 'dock popover');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
});
