// The draw-line tool (INPUT-003): drag from a station across others to build a line, by mouse and by touch; a step
// the sim refuses is explained; Esc drops the line being drawn.
import type { Page } from '@playwright/test';
import { expect, openGame, swipe, test } from './fixtures';

type Pt = { x: number; y: number };
type Live = {
  stations: { id: number; pos: Pt }[];
  lines: { stops: number[] }[];
  netVersion: number;
  inv: { crossings: number; owned: { crossings: number } };
};
type Cam = { worldToScreen(p: Pt, out: Pt): Pt };

/** A paused game. With `banks`, the first two stations sit either side of Verrow's river and no bridges are left. */
async function ready(page: Page, banks = false) {
  await openGame(page);
  await page.evaluate((banks) => {
    const hw = window.__hw!;
    hw.stepTicks!(60);
    (hw.game as { pause(): void }).pause();
    if (!banks) return;
    const w = hw.world!() as unknown as Live; // test setup only: the live world
    w.stations[0]!.pos = { x: 500, y: 470 };
    w.stations[1]!.pos = { x: 680, y: 470 };
    w.inv.crossings = w.inv.owned.crossings = 0;
    w.netVersion++;
  }, banks);
  await page.evaluate(() => new Promise(requestAnimationFrame)); // let the camera settle on the stations
}

/** The first three stations' ids and their points on the page. */
const stations = (page: Page) =>
  page.evaluate(() => {
    const hw = window.__hw!;
    const box = document.querySelector('canvas')!.getBoundingClientRect();
    return (hw.world!() as unknown as Live).stations.slice(0, 3).map((s) => {
      const p = (hw.camera as unknown as Cam).worldToScreen(s.pos, { x: 0, y: 0 });
      return { id: s.id, x: p.x + box.left, y: p.y + box.top };
    });
  });
const lines = (page: Page) =>
  page.evaluate(() => (window.__hw!.world!() as unknown as Live).lines.map((l) => l.stops));

test('a mouse drag across three stations builds a line through all three', async ({ page }) => {
  await ready(page);
  const [a, b, c] = await stations(page);
  await page.mouse.move(a!.x, a!.y);
  await page.mouse.down();
  await page.mouse.move(b!.x, b!.y, { steps: 12 });
  await page.mouse.move(c!.x, c!.y, { steps: 12 });
  await page.mouse.up();
  const built = await lines(page);
  expect(built).toHaveLength(1);
  expect([...built[0]!].sort()).toEqual([a!.id, b!.id, c!.id].sort());
  expect(built[0]![0]).toBe(a!.id);
});

test('a touch drag builds a line too', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch drags go through CDP on the phone');
  await ready(page);
  const [a, b] = await stations(page);
  await swipe(page, [a!, b!]);
  await expect.poll(() => lines(page)).toEqual([[a!.id, b!.id]]);
});

test('a river crossing with no bridges left is refused, explained, and not built', async ({ page }) => {
  await ready(page, true);
  const [a, b] = await stations(page);
  await page.mouse.move(a!.x, a!.y);
  await page.mouse.down();
  await page.mouse.move(b!.x, b!.y, { steps: 12 });
  await expect(page.getByRole('status').filter({ hasText: 'No bridges left' })).toHaveText('No bridges left'); // read out
  await expect(page.locator('[aria-hidden]', { hasText: 'No bridges left' })).toBeVisible();
  expect(
    await page.evaluate(
      () => (window.__hw!.view as unknown as { preview: { invalid: boolean } }).preview.invalid,
    ),
  ).toBe(true);
  await page.mouse.up();
  expect(await lines(page)).toEqual([]);
});

test('Esc drops the line being drawn', async ({ page }) => {
  await ready(page);
  const [a, b] = await stations(page);
  await page.mouse.move(a!.x, a!.y);
  await page.mouse.down();
  await page.mouse.move(b!.x, b!.y, { steps: 12 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(await lines(page)).toEqual([]);
  expect(
    await page.evaluate(() => (window.__hw!.view as unknown as { preview: unknown }).preview),
  ).toBeNull();
});
