// The weekly upgrade choice (UI-011): a week's end opens it, one keypress or one tap chooses, it can't be closed
// any other way, and the game resumes.
import type { Page } from '@playwright/test';
import { expect, openGame, test } from './fixtures';

type Kind = 'line' | 'car' | 'interchange' | 'crossings';
type W = {
  tick: number;
  status: string;
  offer: { options: [Kind, Kind] } | null;
  inv: Record<string, number>;
  rules: { overflow: string };
};
const RESOURCE = { line: 'lines', car: 'cars', interchange: 'interchanges', crossings: 'crossings' };
const AMOUNT = { line: 1, car: 1, interchange: 1, crossings: 2 };

/** Runs the first week out. No lines are built, so overcrowding is switched off (as Zen does) to get there. */
async function weekEnd(page: Page) {
  await openGame(page);
  const w = await page.evaluate(() => {
    const hw = window.__hw!;
    const world = hw.world!() as W;
    world.rules.overflow = 'ignore';
    hw.stepTicks!(7 * 600);
    return { offer: world.offer!, inv: { ...world.inv }, status: world.status };
  });
  expect(w.status).toBe('awaitingUpgrade');
  await expect(page.getByRole('dialog', { name: 'Week 1 complete' })).toBeVisible();
  return w;
}
const world = (page: Page) => page.evaluate(() => window.__hw!.world!() as W);

test('a week end offers two upgrades; 2 takes the second, and the game runs on', async ({ page }) => {
  const { offer, inv } = await weekEnd(page);
  const dialog = page.getByRole('dialog', { name: 'Week 1 complete' });
  await expect(dialog.getByText('+1 locomotive added')).toBeVisible();
  const cards = dialog.locator('[data-offer]');
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toBeFocused();
  // No way out but choosing: Esc does nothing, even twice (Chromium closes a modal on a second Esc).
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  expect((await world(page)).status).toBe('awaitingUpgrade');

  await page.keyboard.press('2');
  await expect(dialog).toBeHidden();
  const kind = offer.options[1];
  const after = await world(page);
  expect(after.inv[RESOURCE[kind]]).toBe(inv[RESOURCE[kind]]! + AMOUNT[kind]);
  expect(after.status).toBe('running');
  expect(after.offer).toBeNull();
  await expect.poll(async () => (await world(page)).tick).toBeGreaterThan(after.tick);
});

test.describe('with motion', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('one tap on a card takes it, after it flies to where it lands', async ({ page }) => {
    const { offer, inv } = await weekEnd(page);
    const dialog = page.getByRole('dialog', { name: 'Week 1 complete' });
    await dialog.locator('[data-offer]').first().click();
    await expect(dialog).toBeHidden();
    const kind = offer.options[0];
    expect((await world(page)).inv[RESOURCE[kind]]).toBe(inv[RESOURCE[kind]]! + AMOUNT[kind]);
    await expect(page.locator('dialog [data-offer][style*="fixed"]')).toHaveCount(0); // the flying copy is gone
  });
});

test('with "choose after 10 s" on, card 1 is taken when the time runs out', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(
    (k) => localStorage.setItem(k, JSON.stringify({ v: 1, autoPickUpgrade: true })),
    'hw.settings.v1',
  );
  const { offer, inv } = await weekEnd(page);
  const dialog = page.getByRole('dialog', { name: 'Week 1 complete' });
  await expect(dialog.getByText('or card 1 is taken in 10 s')).toBeVisible();
  await page.clock.fastForward(10_000);
  await expect(dialog).toBeHidden();
  const kind = offer.options[0];
  expect((await world(page)).inv[RESOURCE[kind]]).toBe(inv[RESOURCE[kind]]! + AMOUNT[kind]);
});
