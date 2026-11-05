// The main menu (UI-012): what it shows, Continue only with a save, arrow keys through every item, the demo
// behind it, the one-time entrance, and time to interactive.
import type { Page } from '@playwright/test';
import { expect, newGame, openMenu, test } from './fixtures';

const item = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
/** The demo canvas's pixels, to tell a moving picture from a still one. */
const pixels = (page: Page) => page.evaluate(() => document.querySelector('canvas')!.toDataURL());

test('it shows the logo, New game, Daily Dispatch, Replays, Settings, Stats and Achievements, and nothing a build lacks', async ({
  page,
}) => {
  await openMenu(page);
  await expect(page.getByText('A metro-building puzzle.')).toBeVisible();
  for (const name of ['New game', 'Daily Dispatch', 'Replays', 'Settings', 'Stats', 'Achievements'])
    await expect(item(page, name)).toBeVisible();
  for (const name of [/Continue/, /Modes/]) await expect(item(page, name)).toHaveCount(0);
  // The demo plays behind, hidden from assistive tech and from the test hook's game.
  await expect(page.locator('canvas')).toHaveCount(1);
  await expect(page.getByRole('img')).toHaveCount(0);
  expect(await page.evaluate(() => window.__hw!.game)).toBeUndefined();
});

test('Continue appears only when a save exists, with its city, week and score', async ({ page }) => {
  await openMenu(page);
  await expect(item(page, /Continue/)).toHaveCount(0);
  // Something this build can't read: no Continue, but a notice that can clear it (PERSIST-003)
  await page.evaluate(() => window.__hw!.idb.put('saves', { v: 1, week: 2 }, 'continue'));
  await page.reload();
  await expect(item(page, 'New game')).toBeVisible();
  await expect(item(page, /Continue/)).toHaveCount(0);
  await expect(page.getByText('This save is from an older version.')).toBeVisible();
  await item(page, 'Discard').click();
  await expect(page.getByText('This save is from an older version.')).toHaveCount(0);
  expect(await page.evaluate(() => window.__hw!.idb.get('saves', 'continue'))).toBeUndefined();

  const world = { v: 1, cityId: 'verrow', tick: 5 * 4200 + 10, stats: { delivered: 42 } };
  await page.evaluate((world) => window.__hw!.idb.put('saves', { v: 1, world, log: [] }, 'continue'), world);
  await page.reload();
  await expect(item(page, 'Continue, Verrow, week 6, 42 delivered')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main menu' }).getByRole('button')).toHaveText([
    /Continue/,
    'New game',
    'Daily Dispatch',
    'Replays',
    'Map editor',
  ]);
});

test('arrow keys reach every item, wrapping at the ends, and Enter picks one', async ({ page }) => {
  await openMenu(page);
  for (const name of [
    'New game',
    'Daily Dispatch',
    'Replays',
    'Map editor',
    'Settings',
    'Stats',
    'Achievements',
    'New game',
  ]) {
    await page.keyboard.press('ArrowDown');
    await expect(item(page, name)).toBeFocused();
  }
  await page.keyboard.press('ArrowUp');
  await expect(item(page, 'Achievements')).toBeFocused();
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowUp');
  await expect(item(page, 'New game')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Choose a city' })).toBeVisible();
});

test('the logo draws itself on the first visit only', async ({ page }) => {
  await openMenu(page);
  const ring = page.locator('h1 svg circle').first();
  await expect(ring).toHaveClass(/animate-\[draw/);
  await newGame(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Quit to menu' }).click();
  await expect(page.getByRole('heading', { name: 'Linesmith' })).toBeVisible();
  await expect(ring).not.toHaveClass(/animate-/);
});

test('it is interactive within 2 s of navigation', async ({ page }) => {
  await page.goto('/');
  await expect(item(page, 'New game')).toBeEnabled();
  expect(await page.evaluate(() => performance.now())).toBeLessThan(2000);
});

test('under reduced motion the demo is one still frame', async ({ page }) => {
  await openMenu(page); // the suite runs with reducedMotion: 'reduce'
  await page.waitForTimeout(300);
  const a = await pixels(page);
  await page.waitForTimeout(700);
  expect(await pixels(page)).toBe(a);
});

test.describe('with motion', () => {
  test.use({ reducedMotion: 'no-preference' });
  test('the demo plays', async ({ page }) => {
    await openMenu(page);
    await page.waitForTimeout(1500); // past the camera's opening ease
    const a = await pixels(page);
    await page.waitForTimeout(700);
    expect(await pixels(page)).not.toBe(a);
  });
});
