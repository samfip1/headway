// Building with the keyboard (A11Y-003): a line of three stations and a second train, with no pointer at all.
import { stationName } from '../src/sim/names';
import type { World } from '../src/sim/types';
import { expect, openGame, scan, test } from './fixtures';

const world = (page: import('@playwright/test').Page) =>
  page.evaluate(() => structuredClone(window.__hw!.world!()) as World);

test('a line of three stations and a train, keyboard only', async ({ page }) => {
  await page.addInitScript(() => history.replaceState(history.state, '', '/?seed=7'));
  await openGame(page);
  await expect.poll(async () => (await world(page)).stations.length).toBe(3);
  const map = page.getByRole('application', { name: 'Metro map' });
  for (let i = 0; i < 20 && !(await map.evaluate((e) => e === document.activeElement)); i++)
    await page.keyboard.press('Tab');
  await expect(map).toBeFocused();
  await expect(map).toHaveAccessibleDescription('Press Enter to build with the keyboard.');

  const echo = page.getByRole('status').filter({ hasText: /^Building on the map/ });
  await page.keyboard.press('Enter');
  await expect(echo).toHaveCount(1);
  const focused = () => page.evaluate(() => window.__hw!.view!.selected);
  const w = await world(page);
  const name = (id: number) =>
    stationName(
      w.seed,
      w.stations.find((s) => s.id === id)!,
    );
  const first = (await focused())!;

  await page.keyboard.press('Enter'); // a line starts here
  await page.keyboard.press('Tab');
  const second = (await focused())!;
  expect(second).not.toBe(first);
  await page.keyboard.press('Enter'); // and is built
  await expect(page.getByRole('status').filter({ hasText: /^Line 1, Ember, built/ })).toHaveText(
    `Line 1, Ember, built: ${name(first)} to ${name(second)}`,
  );
  await scan(page, 'building on the map');
  await expect(page.getByRole('button', { name: /^Line 1\b/ })).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('Tab');
  const third = (await focused())!;
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await world(page)).lines[0]?.stops.length).toBe(3);
  expect(new Set((await world(page)).lines[0]!.stops)).toEqual(new Set([first, second, third]));

  const trains = (await world(page)).trains.length;
  await page.keyboard.press('t');
  await expect.poll(async () => (await world(page)).trains.length).toBe(trains + 1);

  await test
    .info()
    .attach('the focused station', { body: await page.screenshot(), contentType: 'image/png' });
  await page.keyboard.press('Escape'); // stops building, and leaves the game running
  await expect.poll(focused).toBeNull();
  await expect(page.getByRole('dialog', { name: 'Paused' })).toHaveCount(0);
  await expect(map).toBeFocused();
});
