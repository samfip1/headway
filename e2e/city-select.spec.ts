// City Select (UI-013): pick a city by click or by keys and start it, the Living City switch, the cards' maps and
// scores, Back, and the trains moving on a hovered card (only with motion).
import type { Page } from '@playwright/test';
import { expect, openMenu, test } from './fixtures';

const card = (page: Page, city: string) => page.getByRole('button', { name: new RegExp(`^${city}`) });
const gameCity = (page: Page) =>
  page
    .waitForFunction(() => window.__hw?.game && (window.__hw.world!() as { cityId: string }).cityId)
    .then((h) => h.jsonValue());
/** The card's map, as an image, once something is drawn on it. */
const map = (page: Page, i: number) =>
  page
    .waitForFunction((i) => {
      const c = document.querySelectorAll<HTMLCanvasElement>('ul canvas')[i]!;
      const px = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      const colours = new Set<number>();
      for (let j = 0; j < px.length; j += 16) colours.add((px[j]! << 16) | (px[j + 1]! << 8) | px[j + 2]!);
      return colours.size > 20 && c.toDataURL();
    }, i)
    .then((h) => h.jsonValue());

async function openCitySelect(page: Page) {
  await openMenu(page);
  await page.getByRole('button', { name: 'New game' }).click();
  await expect(page.getByRole('heading', { name: 'Choose a city' })).toBeVisible();
}

test('picking Port Calla and pressing Start opens a game in Port Calla', async ({ page }) => {
  await openCitySelect(page);
  await expect(card(page, 'Verrow')).toHaveAttribute('aria-pressed', 'true');
  await card(page, 'Port Calla').click();
  await expect(card(page, 'Port Calla')).toHaveAttribute('aria-pressed', 'true');
  await expect(card(page, 'Verrow')).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Start Port Calla' }).click();
  expect(await gameCity(page)).toBe('port-calla');
});

test('Living City is on unless switched off, and a restart keeps it off', async ({ page }) => {
  const tides = () =>
    page
      .waitForFunction(
        () => window.__hw?.game && { v: (window.__hw.world!() as { rules: { tides: boolean } }).rules.tides },
      )
      .then(async (h) => ((await h.jsonValue()) as { v: boolean }).v);
  await openCitySelect(page);
  const living = page.getByRole('switch', { name: 'Living City' });
  await expect(living).toBeChecked();
  await page.getByRole('button', { name: 'Start Verrow' }).click();
  expect(await tides()).toBe(true);
  await page.goBack();
  await living.click();
  await expect(living).not.toBeChecked();
  await page.getByRole('button', { name: 'Start Verrow' }).click();
  expect(await tides()).toBe(false);
  const before = await page.evaluate(() => window.__hw!.game);
  await page.keyboard.press('Escape');
  await page.getByRole('dialog', { name: 'Paused' }).getByRole('button', { name: 'Restart' }).click();
  await page.getByRole('dialog', { name: 'Restart?' }).getByRole('button', { name: 'Restart' }).click();
  await page.waitForFunction((g) => window.__hw?.game && window.__hw.game !== g, before);
  expect(await tides()).toBe(false);
});

test('the arrow keys move between the cards and Enter starts the one in focus', async ({ page }) => {
  await openCitySelect(page);
  await expect(card(page, 'Verrow')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(card(page, 'Port Calla')).toBeFocused();
  await expect(page.getByRole('button', { name: 'Start Port Calla' })).toBeVisible();
  await page.keyboard.press('ArrowDown'); // onto a locked card: it takes focus, but isn't picked
  await expect(page.getByRole('button', { name: /Seven Fords/ })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Start Port Calla' })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight'); // past the last card, back to the first
  await expect(card(page, 'Verrow')).toBeFocused();
  await page.keyboard.press('ArrowLeft'); // and back again, round to the last
  await expect(page.getByRole('button', { name: /Highmere/ })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(card(page, 'Port Calla')).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await gameCity(page)).toBe('port-calla');
});

test('each card has its own map at the screen pixel ratio (to Auto’s cap), its difficulty and its best score', async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem('hw.records.v1', JSON.stringify({ v: 1, best: { 'verrow/classic': 1812 } })),
  );
  await openCitySelect(page);
  await expect(card(page, 'Verrow')).toContainText('Easy');
  await expect(card(page, 'Verrow')).toContainText('Best 1,812');
  await expect(card(page, 'Port Calla')).toContainText('Medium');
  await expect(card(page, 'Port Calla')).toContainText('No score yet');
  expect(await map(page, 0)).not.toBe(await map(page, 1));
  const sizes = await page.$$eval('ul canvas', (cs) =>
    (cs as HTMLCanvasElement[]).map((c) => ({
      w: c.width,
      want: c.clientWidth * Math.min(devicePixelRatio, matchMedia('(pointer: coarse)').matches ? 1.5 : 2), // PERF-005
    })),
  );
  for (const { w, want } of sizes) expect(Math.abs(w - want)).toBeLessThanOrEqual(1);
});

test('Back goes to the menu', async ({ page }) => {
  await openCitySelect(page);
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('button', { name: 'New game' })).toBeVisible();
});

test('under reduced motion a hovered card stays still', async ({ page, isMobile }) => {
  test.skip(isMobile, 'no hover on touch screens');
  await openCitySelect(page);
  // The map can be drawn again as the cards finish laying out (WebKit, now and then): wait for two reads to agree.
  let before = '';
  await expect
    .poll(async () => before === (before = (await map(page, 0)) as string), { intervals: [200] })
    .toBe(true);
  await card(page, 'Verrow').hover();
  await page.waitForTimeout(600);
  expect(await map(page, 0)).toBe(before);
});

test.describe('with motion', () => {
  test.use({ reducedMotion: 'no-preference' });
  test('the trains run on a hovered card, and stop when the pointer leaves', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no hover on touch screens');
    await openCitySelect(page);
    const still = await map(page, 0);
    await card(page, 'Verrow').hover();
    await expect.poll(() => map(page, 0)).not.toBe(still);
    await page.mouse.move(0, 0);
    const left = await map(page, 0);
    await page.waitForTimeout(300);
    expect(await map(page, 0)).toBe(left);
  });
});
