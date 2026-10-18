// The line strip (UI-008): select lines by key or click, delete with a confirm, and every part reachable by
// keyboard. Drawing lines comes with INPUT-003, so these build theirs through the command queue.
import type { Locator, Page } from '@playwright/test';
import { expect, openGame, scan, test } from './fixtures';

type W = { stations: { id: number }[]; lines: { id: number; slot: number }[] };

/** A paused game with two lines through the opening stations: line 1 (slot 0) and line 2 (slot 1). */
async function twoLines(page: Page) {
  await openGame(page);
  await page.evaluate(() => {
    const hw = window.__hw!;
    hw.stepTicks!(60);
    (hw.game as { pause(): void }).pause();
    const [a, b, c] = (hw.world!() as W).stations;
    hw.queue!({ t: 'line.create', stops: [a!.id, b!.id] });
    hw.queue!({ t: 'line.create', stops: [b!.id, c!.id] });
  });
  await expect(page.getByRole('button', { name: 'Line 2, Tide' })).toBeVisible();
}
/** Tabs until `target` has focus, as a keyboard user would. */
async function tabTo(page: Page, target: Locator) {
  for (let i = 0; i < 15 && !(await target.evaluate((e) => e === document.activeElement)); i++)
    await page.keyboard.press('Tab');
  await expect(target).toBeFocused();
}
const lines = (page: Page) => page.evaluate(() => (window.__hw!.world!() as W).lines.map((l) => l.slot));
const picked = (page: Page) => page.evaluate(() => window.__hw!.view!.line);

test('press 2 to select line 2, then delete it and confirm: the line is gone and its slot is free', async ({
  page,
}) => {
  await twoLines(page);
  const chip = page.getByRole('button', { name: 'Line 2, Tide' });
  await page.keyboard.press('2');
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  const id = await page.evaluate(() => (window.__hw!.world!() as W).lines.find((l) => l.slot === 1)!.id);
  expect(await picked(page)).toBe(id); // the renderer is told which line to highlight

  await page.keyboard.press('Delete');
  const dialog = page.getByRole('dialog', { name: 'Delete line 2?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Delete line' }).click();
  await expect(dialog).toBeHidden();
  expect(await lines(page)).toEqual([0]);
  await expect(chip).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Lines' })).toContainText('2free');
  expect(await picked(page)).toBeNull();
});

test('Esc clears the selection; cancelling the confirm keeps the line', async ({ page }) => {
  await twoLines(page);
  await page.keyboard.press('1');
  await expect(page.getByRole('button', { name: 'Line 1, Ember' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Backspace');
  const dialog = page.getByRole('dialog', { name: 'Delete line 1?' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  expect(await lines(page)).toEqual([0, 1]);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Line 1, Ember' })).toHaveAttribute('aria-pressed', 'false');
  expect(await picked(page)).toBeNull();
});

test('keyboard only: Tab to a line, open its popover, delete it through the confirm', async ({ page }) => {
  await twoLines(page);
  await tabTo(page, page.getByRole('button', { name: 'Line 1, Ember' }));
  await page.keyboard.press('Enter');
  const pop = page.getByRole('dialog', { name: 'Line 1, Ember' });
  await expect(pop).toContainText('2 stops, 1 train'); // a new line gets a train from the dock
  await expect(pop.getByRole('button', { name: 'Delete line' })).toBeFocused();
  await scan(page, 'line popover');
  await page.keyboard.press('Enter');
  const confirm = page.getByRole('dialog', { name: 'Delete line 1?' });
  await expect(confirm).toBeVisible();
  await scan(page, 'delete line confirm');
  await page.keyboard.press('Tab'); // Cancel has focus first; the delete button is next
  await expect(confirm.getByRole('button', { name: 'Delete line' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(confirm).toBeHidden();
  expect(await lines(page)).toEqual([1]);
});

test('locked slots say how to earn them; chips are 44 px tall on touch', async ({ page, isMobile }) => {
  await twoLines(page);
  await page.mouse.move(0, 0); // on phones the click on New game leaves it over a locked slot, whose tooltip opens too
  const locked = page.getByRole('button', { name: 'Line 4, locked' });
  await tabTo(page, locked);
  await expect(locked).toHaveAccessibleDescription('Earn more lines from weekly upgrades');
  await expect(page.locator('[role=tooltip]:popover-open')).toHaveText(
    'Earn more lines from weekly upgrades',
  );
  await expect(page.getByRole('button', { name: /locked/ })).toHaveCount(3); // Verrow: 6 slots, 3 owned
  if (isMobile)
    expect(
      (await page.getByRole('button', { name: 'Line 1, Ember' }).boundingBox())!.height,
    ).toBeGreaterThanOrEqual(44);
});
