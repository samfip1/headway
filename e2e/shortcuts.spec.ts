// Keyboard shortcuts (INPUT-006): each one on the sheet works, the sheet lists them by context, and none of them
// act while a dialog is open or a field has focus. Esc while drawing is in draw-line.spec.ts, upgrade keys are in
// upgrade.spec.ts, and the menu's arrow keys are in menu.spec.ts.
import type { Page } from '@playwright/test';
import { SHORTCUTS } from '../src/app/shortcuts';
import { expect, openGame, openMenu, openPanel, test } from './fixtures';

type W = { stations: { id: number }[] };
type G = { paused: boolean; speed: number; pause(): void };

const cam = (page: Page) =>
  page.evaluate(() => {
    const { x, y, zoom } = window.__hw!.camera!;
    return { x, y, zoom };
  });
const game = (page: Page) =>
  page.evaluate(() => {
    const { paused, speed } = window.__hw!.game as G;
    return { paused, speed };
  });
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Keyboard shortcuts' });
const chip = (page: Page, n: number) => page.getByRole('button', { name: new RegExp(`^Line ${n},`) });

/** A game with the camera in the middle of the city, zoomed in so it can pan every way. */
async function zoomedIn(page: Page) {
  await openGame(page);
  await page.evaluate(() => {
    const c = window.__hw!.camera!;
    c.zoomAt(c.w / 2, c.h / 2, 1.5 / c.zoom);
    c.autoFit = c.nudge = false;
  });
}

test('arrow keys pan the map', async ({ page }) => {
  await zoomedIn(page);
  for (const [key, dx, dy] of [
    ['ArrowRight', 1, 0],
    ['ArrowLeft', -1, 0],
    ['ArrowDown', 0, 1],
    ['ArrowUp', 0, -1],
  ] as const) {
    const a = await cam(page);
    await page.keyboard.press(key);
    const b = await cam(page);
    expect(Math.sign(Math.round(b.x - a.x)), key).toBe(dx);
    expect(Math.sign(Math.round(b.y - a.y)), key).toBe(dy);
  }
});

test('+ and − zoom about the middle, = does what + does, and F fits the city', async ({ page }) => {
  await zoomedIn(page);
  const a = await cam(page);
  for (const key of ['+', '=']) {
    const before = await cam(page);
    await page.keyboard.press(key);
    expect((await cam(page)).zoom).toBeGreaterThan(before.zoom);
  }
  expect((await cam(page)).x).toBeCloseTo(a.x, 3);
  await page.keyboard.press('-');
  await page.keyboard.press('-');
  expect((await cam(page)).zoom).toBeCloseTo(a.zoom, 6);
  await page.keyboard.press('f');
  expect((await cam(page)).zoom).toBeLessThan(a.zoom);
});

test('Space pauses, and [ and ] change the speed', async ({ page }) => {
  await openGame(page);
  await page.keyboard.press('Space');
  expect((await game(page)).paused).toBe(true);
  await page.keyboard.press('Space');
  expect((await game(page)).paused).toBe(false);
  await page.keyboard.press(']');
  expect((await game(page)).speed).toBe(2);
  await page.keyboard.press('[');
  expect((await game(page)).speed).toBe(1);
});

test('holding Space pauses once', async ({ page }) => {
  await openGame(page);
  for (let i = 0; i < 4; i++) await page.keyboard.down('Space'); // the later ones are key repeats
  await page.keyboard.up('Space');
  expect((await game(page)).paused).toBe(true);
});

test('the arrows still pan after a click on a speed, but move the choice once it is tabbed to', async ({
  page,
}) => {
  await zoomedIn(page);
  await openPanel(page, 'Speed');
  await page.getByText('2×', { exact: true }).click();
  const a = await cam(page);
  await page.keyboard.press('ArrowRight');
  expect((await cam(page)).x).toBeGreaterThan(a.x);
  expect((await game(page)).speed).toBe(2);
  await page.keyboard.press('Space');
  expect((await game(page)).paused).toBe(true);
  await page.keyboard.press('Space');

  await page.getByRole('button', { name: 'Menu' }).focus();
  await page.keyboard.press('Tab');
  while (!(await page.evaluate(() => document.activeElement!.matches('input[type=radio]'))))
    await page.keyboard.press('Tab');
  const b = await cam(page);
  await page.keyboard.press('ArrowRight');
  expect((await game(page)).speed).toBe(4);
  expect(await cam(page)).toEqual(b);
});

test('1 to 7 select a line, Esc clears it, and Delete asks to delete it', async ({ page }) => {
  await openGame(page);
  await page.evaluate(() => {
    const hw = window.__hw!;
    (hw.game as G).pause();
    hw.stepTicks!(60);
    const [a, b, c] = (hw.world!() as W).stations;
    hw.queue!({ t: 'line.create', stops: [a!.id, b!.id] });
    hw.queue!({ t: 'line.create', stops: [b!.id, c!.id] });
  });
  await expect(chip(page, 2)).toBeVisible(); // the strip's keys know the line once it has rendered
  for (const n of [1, 2]) {
    await page.keyboard.press(String(n));
    await expect(chip(page, n)).toHaveAttribute('aria-pressed', 'true');
  }
  await page.keyboard.press('7'); // no such line: nothing changes
  await expect(chip(page, 2)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(chip(page, 2)).toHaveAttribute('aria-pressed', 'false');
  for (const key of ['Delete', 'Backspace']) {
    await page.keyboard.press('1');
    await page.keyboard.press(key);
    const ask = page.getByRole('dialog', { name: 'Delete line 1?' });
    await expect(ask).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(ask).toBeHidden();
  }
  await page.keyboard.press('Escape'); // clears the selection
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Paused' })).toBeVisible();
});

test('? opens the sheet, which lists every shortcut by context, and the game waits', async ({ page }) => {
  await openGame(page);
  await page.keyboard.press('?');
  await expect(sheet(page)).toBeVisible();
  expect((await game(page)).paused).toBe(true);
  await expect(sheet(page).getByRole('heading', { level: 3 })).toHaveText([
    ...new Set(Object.values(SHORTCUTS).map((s) => s.group)),
  ]);
  for (const { group, does, keys } of Object.values(SHORTCUTS)) {
    const section = sheet(page)
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: group }) });
    const row = section.locator('dl > div').filter({ hasText: does });
    await expect(row, does).toHaveCount(1);
    await expect(row.locator('kbd').first(), does).toBeVisible();
    expect(await row.locator('kbd').count(), does).toBe(Math.min(keys.length, keys.length === 7 ? 2 : 4));
  }
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toBeHidden();
  expect((await game(page)).paused).toBe(false);

  await page.keyboard.press('Space'); // a game paused before stays paused
  await page.keyboard.press('?');
  await expect(sheet(page)).toBeVisible();
  await sheet(page).getByRole('button', { name: 'Close' }).click();
  await expect(sheet(page)).toBeHidden();
  expect((await game(page)).paused).toBe(true);
});

test('behind the sheet no shortcut acts, even once a click has left focus on the body', async ({ page }) => {
  await zoomedIn(page);
  await page.keyboard.press('?');
  await expect(sheet(page)).toBeVisible();
  await sheet(page).getByRole('heading', { name: 'Keyboard shortcuts' }).click();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  const [a, g] = [await cam(page), await game(page)];
  for (const key of ['Space', ']', '+', 'f', '1', 'ArrowLeft']) await page.keyboard.press(key);
  expect(await cam(page)).toEqual(a);
  expect(await game(page)).toEqual(g);
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toBeHidden();
  await expect(page.getByRole('dialog', { name: 'Paused' })).toBeHidden();
});

test('shortcuts are ignored while typing in a field', async ({ page }) => {
  await zoomedIn(page);
  await page.evaluate(() => {
    const el = document.createElement('input');
    document.body.append(el);
    el.focus();
  });
  const [a, g] = [await cam(page), await game(page)];
  await page.keyboard.type(' ]+-f1?');
  await page.keyboard.press('ArrowLeft');
  expect(await cam(page)).toEqual(a);
  expect(await game(page)).toEqual(g);
  await expect(page.locator('body > input')).toHaveValue(' ]+-f1?');
  await expect(sheet(page)).toBeHidden();
});

test('the main menu opens the sheet from its hint and from ?', async ({ page, isMobile }) => {
  await openMenu(page);
  const hint = page.getByRole('button', { name: 'Shortcuts' });
  if (isMobile) await expect(hint).toBeHidden();
  else {
    await hint.press('Enter'); // Safari doesn't focus a button on click, so there'd be no focus to return to
    await expect(sheet(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toBeHidden();
    await expect(hint).toBeFocused();
  }
  await page.keyboard.press('?');
  await expect(sheet(page)).toBeVisible();
});
