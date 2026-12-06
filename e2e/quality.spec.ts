// Render quality (PERF-005): Battery draws at one device pixel per CSS pixel and 30 frames a second. Auto on a phone
// starts at 1.5 and, when the frames run slow, steps down to 1 and then drops the glow and the heat layer, all in the
// same game. Auto holds still under automation unless the page asks with `?adapt`.
import type { Page } from '@playwright/test';
import { KEY } from '@/persist/settings';
import { expect, newGame, record, test } from './fixtures';

/** Backing pixels per CSS pixel on the map. */
const scale = (page: Page) =>
  page
    .getByRole('application', { name: 'Metro map' })
    .evaluate((c: HTMLCanvasElement) => Math.round((c.width / c.clientWidth) * 100) / 100);

async function open(page: Page, query: string) {
  await page.goto(`/?perf${query}`);
  await page.waitForFunction(() => window.__hw?.ready);
  await newGame(page);
  await page.waitForFunction(() => window.__hw?.perf && window.__hw.game);
}

test('Battery: one device pixel per CSS pixel, and 30 frames a second', async ({ page }) => {
  await page.addInitScript((k) => localStorage.setItem(k, JSON.stringify({ v: 1, quality: 'battery' })), KEY);
  await open(page, '');
  expect(await scale(page)).toBe(1);
  const frames = await record(page, 2000);
  expect(frames.length).toBeLessThanOrEqual(62); // 30 a second, and a frame of slack at each end
  expect(frames.length).toBeGreaterThan(20); // still running, even on a loaded machine
  expect(frames.filter(([ms]) => ms > 0 && ms < 29)).toEqual([]); // never sooner than 30 fps allows
});

test('Auto on a phone: starts at 1.5, and slow frames step it down in the same game', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'chrome-phone', 'a phone DPR shows the cap; CPU throttling needs Chromium');
  test.setTimeout(60_000);
  await open(page, '&adapt');
  expect(await scale(page)).toBe(1.5);
  const game = await page.evaluateHandle(() => window.__hw!.game);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 20 });
  await expect.poll(() => scale(page), { timeout: 15_000 }).toBe(1);
  await expect
    .poll(() => page.evaluate(() => window.__hw!.view!.pulse.heatOff), { timeout: 30_000 })
    .toBe(true); // the last step
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  expect(await page.evaluate((g) => g === window.__hw!.game, game)).toBe(true);
});

test('Auto holds still under automation without ?adapt', async ({ page }, info) => {
  test.skip(info.project.name !== 'chrome-phone', 'CPU throttling needs Chromium');
  await open(page, '');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 20 });
  await page.waitForTimeout(5000); // two windows and more
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  expect(await scale(page)).toBe(1.5);
});
