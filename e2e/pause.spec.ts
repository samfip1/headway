// The pause dialog (UI-014): Esc or the Menu button opens it and pauses, every action works from the keyboard, and
// the map behind it is blurred. The speed control's pause leaves it shut.
import type { Page } from '@playwright/test';
import { expect, openGame, test } from './fixtures';

type W = { tick: number; stations: { id: number }[] };
type G = { paused: boolean; pause(): void };

const tick = (page: Page) => page.evaluate(() => (window.__hw!.world!() as W).tick);
const paused = (page: Page) => page.evaluate(() => (window.__hw!.game as G).paused);
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Paused' });
const filter = (page: Page) => page.locator('canvas').evaluate((c) => getComputedStyle(c).filter);

test('Esc opens it and pauses with focus on Resume; Esc again resumes', async ({ page }) => {
  await openGame(page);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByRole('button', { name: 'Resume' })).toBeFocused();
  expect(await paused(page)).toBe(true);
  const t = await tick(page);
  await page.waitForTimeout(300);
  expect(await tick(page)).toBe(t);
  await expect.poll(() => filter(page)).toContain('blur(4px)');

  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect.poll(() => tick(page)).toBeGreaterThan(t);
  await expect.poll(() => filter(page)).toBe('none');
});

test('Resume by keyboard continues; a game paused before stays paused', async ({ page }) => {
  await openGame(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press('Enter'); // on Resume
  await expect(dialog(page)).toBeHidden();
  expect(await paused(page)).toBe(false);

  await page.keyboard.press('Space'); // the speed control's pause doesn't open the dialog
  expect(await paused(page)).toBe(true);
  await expect(dialog(page)).toBeHidden();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
  expect(await paused(page)).toBe(true);
});

test('Restart asks first; Cancel keeps the run, Restart starts a new one', async ({ page }) => {
  await openGame(page);
  await page.evaluate(() => window.__hw!.stepTicks!(300));
  const before = await page.evaluate(() => window.__hw!.game);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter'); // on Restart
  const confirm = page.getByRole('dialog', { name: 'Restart?' });
  await expect(confirm).toBeVisible();
  await page.keyboard.press('Escape'); // closes the confirm only
  await expect(confirm).toBeHidden();
  await expect(dialog(page)).toBeVisible();
  expect(await tick(page)).toBeGreaterThanOrEqual(300);

  await dialog(page).getByRole('button', { name: 'Restart' }).click();
  await confirm.getByRole('button', { name: 'Restart' }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByText('0 delivered')).toBeVisible();
  await page.waitForFunction((g) => window.__hw?.game && window.__hw.game !== g, before);
  expect(await tick(page)).toBeLessThan(300);
  expect(await paused(page)).toBe(false);
  await expect(page.locator('canvas')).toHaveCount(1);
});

test('Settings stacks above the pause dialog, and Esc comes back to it', async ({ page }) => {
  await openGame(page);
  await page.keyboard.press('Escape');
  await dialog(page).getByRole('button', { name: 'Settings' }).press('Enter');
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(settings).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByRole('button', { name: 'Settings' })).toBeFocused();
  expect(await paused(page)).toBe(true);
});

test('Quit by keyboard returns to the menu', async ({ page }) => {
  await openGame(page);
  await page.keyboard.press('Escape');
  await dialog(page).getByRole('button', { name: 'Quit to menu' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Linesmith' })).toBeVisible();
  await expect(page.getByRole('application', { name: 'Metro map' })).toHaveCount(0);
});

test('with a line selected, Esc clears it first and opens the dialog on the next press', async ({ page }) => {
  await openGame(page);
  await page.evaluate(() => {
    const hw = window.__hw!;
    hw.stepTicks!(60);
    (hw.game as G).pause();
    const [a, b] = (hw.world!() as W).stations;
    hw.queue!({ t: 'line.create', stops: [a!.id, b!.id] });
  });
  const chip = page.getByRole('button', { name: 'Line 1, Ember' });
  await expect(chip).toBeVisible(); // the strip's keys know the line once it has rendered
  await page.keyboard.press('1');
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(chip).toHaveAttribute('aria-pressed', 'false');
  await expect(dialog(page)).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeVisible();
});
