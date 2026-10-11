// Seed links (UI-018): `?city=verrow&seed=123` asks first, then starts that city on that seed; a bad link says so
// and leaves the player on the menu. Either way the link leaves the address bar.
import { expect, test } from './fixtures';

const ready = (page: import('@playwright/test').Page) => page.waitForFunction(() => window.__hw?.ready);

test('a seed link asks, then plays that city on that seed', async ({ page }) => {
  await page.goto('/?city=port-calla&seed=123');
  await ready(page);
  const card = page.getByRole('dialog', { name: 'Play Port Calla?' });
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Play' }).click();
  await page.waitForFunction(() => window.__hw?.game);
  const w = await page.evaluate(() => window.__hw!.world!() as { seed: number; cityId: string });
  expect(w).toMatchObject({ seed: 123, cityId: 'port-calla' });
  expect(new URL(page.url()).search).toBe('');
});

test('Not now stays on the menu, and a reload does not ask again', async ({ page }) => {
  await page.goto('/?city=verrow&seed=123');
  await ready(page);
  await page.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('button', { name: 'New game' })).toBeVisible();
  await page.reload();
  await ready(page);
  await expect(page.getByRole('button', { name: 'New game' })).toBeVisible();
  await expect(page.getByRole('dialog')).toBeHidden();
});

for (const q of ['?city=atlantis&seed=1', '?city=verrow&seed=banana', '?city=verrow&seed=4294967296']) {
  test(`a bad link (${q}) says so and leaves the menu`, async ({ page }) => {
    await page.goto(`/${q}`);
    await ready(page);
    const card = page.getByRole('dialog', { name: "This link doesn't open a game" });
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: 'OK' }).click();
    await expect(card).toBeHidden();
    await expect(page.getByRole('button', { name: 'New game' })).toBeVisible();
    expect(new URL(page.url()).search).toBe('');
  });
}
