// Map links (CITY-008): Share in the editor puts the map and its rules in a link; opened on another device, the link
// shows the map's card and never starts by itself, Play plays exactly that map and Save to library keeps it. A
// custom game's Share links the map with its seed. A link that doesn't hold a playable map says so.
import type { Browser, Page } from '@playwright/test';
import type { CityConfig, World } from '../src/sim/types';
import { expect, openMenu, scan, test } from './fixtures';

/** Share sheets off and the clipboard caught, so a Share lands in `window.copied`. */
const catchClipboard = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (t: string) => void ((window as unknown as { copied: string }).copied = t) },
    });
  });
const copiedLink = async (page: Page) => {
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { copied?: string }).copied))
    .toBeTruthy();
  const text = await page.evaluate(() => (window as unknown as { copied: string }).copied);
  return text.split('\n')[1]!;
};
/** The link opened in a new browser context: another device, with nothing stored. */
async function elsewhere(browser: Browser, url: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto(url);
  return page;
}

test('a map shared from the editor opens elsewhere as the same map, and waits to be played or kept', async ({
  page,
  browser,
}) => {
  await catchClipboard(page);
  await openMenu(page);
  await page.getByRole('button', { name: 'Map editor' }).click();
  await page.getByRole('button', { name: 'Copy Port Calla' }).click();
  await page.waitForFunction(() => window.__hw?.editor);
  const config = await page.evaluate(() => window.__hw!.editor!.draft());
  await page.getByRole('button', { name: 'Share' }).click();
  await expect(page.getByText('Link copied')).toBeVisible();
  const url = await copiedLink(page);
  expect(url).toMatch(/#\/c\/[A-Za-z0-9_-]+$/);

  const other = await elsewhere(browser, url);
  const card = other.getByRole('dialog', { name: `Play ${config.name}?` });
  await expect(card).toBeVisible();
  await expect(card.getByRole('img', { name: `Map of ${config.name}` })).toBeVisible();
  expect(await other.evaluate(() => window.__hw?.game)).toBeUndefined(); // nothing started
  await scan(other, 'map link card');
  await card.getByRole('button', { name: 'Save to library' }).click();
  await expect(other.getByRole('heading', { name: 'Map editor' })).toBeVisible();
  expect(new URL(other.url()).hash).toBe(''); // a reload won't ask again
  await other.getByRole('button', { name: `Open ${config.name}` }).click();
  await other.waitForFunction(() => window.__hw?.editor);
  expect(await other.evaluate(() => window.__hw!.editor!.draft())).toEqual(config);

  await other.goto('about:blank');
  await other.goto(url);
  await other
    .getByRole('dialog', { name: `Play ${config.name}?` })
    .getByRole('button', { name: 'Play' })
    .click();
  await other.waitForFunction(() => (window.__hw?.world?.() as World | undefined)?.stations.length === 3);
  const city = await other.evaluate(() => (window.__hw!.world!() as World).city as CityConfig);
  expect(city).toEqual(config);
  await other.context().close();
});

test("a custom game's Share links its map on its seed; the link's games all start the same", async ({
  page,
  browser,
}) => {
  await catchClipboard(page);
  await openMenu(page);
  await page.getByRole('button', { name: 'Map editor' }).click();
  await page.getByRole('button', { name: 'Copy Verrow' }).click();
  await page.waitForFunction(() => window.__hw?.editor);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Saved' })).toBeDisabled();
  await page.getByRole('button', { name: 'Back' }).first().click();
  await page.getByRole('button', { name: 'Map editor' }).click();
  await page.getByRole('button', { name: 'Play Copy of Verrow' }).click();
  await page.waitForFunction(() => (window.__hw?.world?.() as World | undefined)?.stations.length === 3);
  const { seed, opening } = await page.evaluate(() => {
    const hw = window.__hw!;
    const w = () => hw.world!() as World;
    const opening = w().stations.map((s) => s.pos);
    hw.queue!({
      t: 'line.create',
      stops: w()
        .stations.slice(0, 3)
        .map((s) => s.id),
    });
    for (let i = 0; i < 400 && w().status !== 'over'; i++) {
      if (w().status === 'awaitingUpgrade') hw.queue!({ t: 'upgrade.choose', pick: 0 });
      hw.stepTicks!(150);
    }
    return { seed: w().seed, opening };
  });
  await page
    .getByRole('dialog', { name: /couldn't cope\.$/ })
    .getByRole('button', { name: 'Share' })
    .click();
  const url = await copiedLink(page);

  const other = await elsewhere(browser, url);
  const card = other.getByRole('dialog', { name: 'Play Copy of Verrow?' });
  await expect(card).toContainText("You'll start on the same stations as the person who shared it.");
  await card.getByRole('button', { name: 'Play' }).click();
  await other.waitForFunction(() => (window.__hw?.world?.() as World | undefined)?.stations.length === 3);
  const there = await other.evaluate(() => window.__hw!.world!() as World);
  expect([there.seed, there.stations.map((s) => s.pos)]).toEqual([seed, opening]);
  await other.context().close();
});

test("a link that's been cut short or tampered with says so, and the menu carries on", async ({ page }) => {
  await page.goto('/#/c/AAAAbroken');
  const card = page.getByRole('dialog', { name: "This link doesn't open a map" });
  await expect(card).toContainText('It may have been cut short when it was copied.');
  await card.getByRole('button', { name: 'OK' }).click();
  await expect(page.getByRole('button', { name: 'New game' })).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
});
