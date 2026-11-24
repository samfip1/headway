// Screen-reader announcements and the network summary (A11Y-004): crowding is read out by station name, game over
// assertively, nothing when the switch is off; N and the pause menu open the summary, and the game waits meanwhile.
import type { Page } from '@playwright/test';
import { stationName } from '../src/sim/names';
import type { World } from '../src/sim/types';
import { expect, openGame, test } from './fixtures';

/** Fills the opening stations (no lines) at 8× demand until one passes half its timer; returns its name. */
const crowd = (page: Page) =>
  page.evaluate(() => {
    const hw = window.__hw!;
    (hw.game as { pause(): void }).pause();
    const w = () => hw.world!() as World;
    (w().rules as { demandScale: number }).demandScale = 8;
    const worst = () => [...w().stations].sort((a, b) => b.crowd - a.crowd)[0];
    for (let i = 0; i < 2000 && (worst()?.crowd ?? 0) < 0.5; i++) hw.stepTicks!(10);
    return { seed: w().seed, station: structuredClone(worst()!) };
  });

const said = (page: Page, text: string | RegExp) => page.getByRole('status').filter({ hasText: text });

test('crowding is read out by name, and game over assertively', async ({ page }) => {
  await openGame(page);
  const { seed, station } = await crowd(page);
  await expect(said(page, `${stationName(seed, station)} is crowding: 50 %`)).toHaveCount(1);

  await page.evaluate(() => {
    const hw = window.__hw!;
    for (let i = 0; i < 400 && (hw.world!() as World).status !== 'over'; i++) {
      if ((hw.world!() as World).status === 'awaitingUpgrade') hw.queue!({ t: 'upgrade.choose', pick: 0 });
      hw.stepTicks!(150);
    }
  });
  await expect(page.locator('[aria-live="assertive"]')).toHaveText(/couldn't cope\. \d+ delivered\.$/);
});

test('with announcements off in Settings, nothing is read out', async ({ page }) => {
  await openGame(page);
  await page.keyboard.press('Escape');
  await page.getByRole('dialog', { name: 'Paused' }).getByRole('button', { name: 'Settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
  await settings.getByRole('tab', { name: 'Accessibility' }).click();
  const on = settings.getByRole('switch', { name: 'Screen-reader announcements' });
  await expect(on).toBeChecked();
  await on.click();
  await settings.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('dialog', { name: 'Paused' }).getByRole('button', { name: 'Resume' }).click();

  await crowd(page);
  await page.waitForTimeout(500); // as long as the announcement took above
  await expect(said(page, 'is crowding')).toHaveCount(0);
});

test('N opens the network summary, which the pause menu also opens; the game waits while it is open', async ({
  page,
}) => {
  await openGame(page);
  const names = await page.evaluate(() => {
    const hw = window.__hw!;
    hw.stepTicks!(5); // the opening stations arrive on tick 1
    const w = hw.world!() as World;
    hw.queue!({ t: 'line.create', stops: w.stations.slice(0, 2).map((s) => s.id) });
    return { seed: w.seed, stations: structuredClone(w.stations) };
  });
  const [a, b] = names.stations.map((s) => stationName(names.seed, s));

  await page.keyboard.press('n');
  const sheet = page.getByRole('dialog', { name: 'Network summary' });
  await expect(sheet.getByRole('listitem')).toHaveText([new RegExp(`^Line 1, Ember1 train${a}, ${b}$`)]);
  await expect(sheet.getByRole('row')).toHaveCount(names.stations.length + 1);
  const tick = () => page.evaluate(() => (window.__hw!.world!() as World).tick);
  const at = await tick();
  await page.waitForTimeout(300);
  expect(await tick()).toBe(at);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect.poll(tick).toBeGreaterThan(at);

  // From the pause menu by keyboard (Safari doesn't focus a clicked button), and back to it
  await page.keyboard.press('Escape');
  const button = page
    .getByRole('dialog', { name: 'Paused' })
    .getByRole('button', { name: 'Network summary' });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
});
