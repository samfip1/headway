// The settings store (PERSIST-001) in a real browser: saved settings come back after a reload, and bad data
// in storage falls back to the defaults without breaking the app.
import { KEY } from '@/persist/settings';
import { expect, openGame, openMenu, test } from './fixtures';

const html = (page: import('@playwright/test').Page) => page.locator('html');

test('saved settings are applied after a reload', async ({ page }) => {
  await openMenu(page);
  await expect(html(page)).toHaveAttribute('data-theme', 'dusk');
  const saved = { v: 1, theme: 'daylight', largeUi: true, reduceMotion: 'on', quality: 'battery' };
  await page.evaluate(({ k, v }) => localStorage.setItem(k, v), { k: KEY, v: JSON.stringify(saved) });
  await openGame(page);
  await expect(html(page)).toHaveAttribute('data-theme', 'daylight');
  await expect(html(page)).toHaveAttribute('data-scale', 'large');
  await expect(html(page)).toHaveAttribute('data-motion', 'reduce');
  expect(await html(page).evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('18.4px');
  // Battery quality: one backing pixel per CSS pixel
  const canvas = page.getByRole('application', { name: 'Metro map' });
  await expect
    .poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.width - Math.round(c.clientWidth)))
    .toBe(0);
});

test('corrupt settings fall back to the defaults', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', (m) => void (m.type() === 'warning' && warnings.push(m.text())));
  await openMenu(page);
  await page.evaluate((k) => localStorage.setItem(k, '{"v":1,"theme":'), KEY);
  await openGame(page);
  await expect(html(page)).toHaveAttribute('data-theme', 'dusk');
  expect(warnings.some((w) => w.includes(KEY))).toBe(true);
});

// The settings dialog (UI-016)
const dialog = (page: import('@playwright/test').Page) =>
  page.getByRole('dialog', { name: 'Settings', exact: true });

test('the theme set in Settings applies at once and survives a reload; Reset puts it back', async ({
  page,
}) => {
  await openMenu(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await dialog(page).getByRole('tab', { name: 'Display' }).click();
  await dialog(page).getByText('Daylight', { exact: true }).click();
  await expect(html(page)).toHaveAttribute('data-theme', 'daylight');
  await page.reload();
  await page.waitForFunction(() => window.__hw?.ready);
  await expect(html(page)).toHaveAttribute('data-theme', 'daylight');

  await page.getByRole('button', { name: 'Settings' }).click();
  await dialog(page).getByRole('button', { name: 'Reset to defaults' }).click();
  await page
    .getByRole('dialog', { name: 'Reset all settings?' })
    .getByRole('button', { name: 'Reset' })
    .click();
  await expect(html(page)).toHaveAttribute('data-theme', 'dusk');
  await expect(dialog(page)).toBeVisible();
});

test('the tabs work by keyboard alone', async ({ page }) => {
  await openMenu(page);
  await page.getByRole('button', { name: 'Settings' }).press('Enter');
  const tab = (name: string) => dialog(page).getByRole('tab', { name });
  await tab('Sound').focus();
  await page.keyboard.press('ArrowRight');
  await expect(tab('Motion')).toBeFocused();
  await expect(tab('Motion')).toHaveAttribute('aria-selected', 'true');
  await expect(dialog(page).getByRole('tabpanel', { name: 'Motion' })).toBeVisible();
  await page.keyboard.press('End');
  await expect(tab('Gameplay')).toBeFocused();
  await page.keyboard.press('ArrowRight'); // wraps
  await expect(tab('Sound')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(tab('Gameplay')).toBeFocused();
  await page.keyboard.press('Home');
  await expect(tab('Sound')).toBeFocused();
  // Tab leaves the tab list for the panel's first control, and Esc closes the dialog.
  await page.keyboard.press('Tab');
  await expect(dialog(page).getByLabel('Master')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(dialog(page).getByLabel('Master')).toHaveValue('81');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Settings' })).toBeFocused();
});

test('the game follows its settings: starting speed at the start, the camera switches live', async ({
  page,
}) => {
  await openMenu(page);
  const saved = { v: 1, speed: 2, autoFit: false, nudge: false };
  await page.evaluate(({ k, v }) => localStorage.setItem(k, v), { k: KEY, v: JSON.stringify(saved) });
  await openGame(page);
  const state = () =>
    page.evaluate(() => {
      const hw = window.__hw!;
      return {
        speed: (hw.game as { speed: number }).speed,
        autoFit: hw.camera!.autoFit,
        nudge: hw.camera!.nudge,
      };
    });
  expect(await state()).toEqual({ speed: 2, autoFit: false, nudge: false });

  await page.keyboard.press('Escape');
  await page.getByRole('dialog', { name: 'Paused' }).getByRole('button', { name: 'Settings' }).click();
  await dialog(page).getByRole('tab', { name: 'Motion' }).click();
  await dialog(page).getByText('Camera auto-fit').click();
  await dialog(page).getByText('Camera nudge').click();
  expect(await state()).toEqual({ speed: 2, autoFit: true, nudge: true });
});
