// Line rendering (CANVAS-006) in the running game: a line is drawn in its own colour, goes when it is deleted, and
// dims when another line is picked in the strip (its trains with it). Counts the canvas pixels that are exactly the
// line's colour.
import type { Page } from '@playwright/test';
import { expect, openGame, test } from './fixtures';

type W = { stations: { id: number }[]; lines: { id: number; slot: number }[] };

/** Canvas pixels within 2 of `--line-<n>` in every channel. */
const inColour = (page: Page, n: number) =>
  page.evaluate((n) => {
    const hex = getComputedStyle(document.documentElement).getPropertyValue(`--line-${n}`).trim();
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const canvas = document.querySelector('canvas')!;
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4)
      if (
        Math.abs(data[i]! - r!) <= 2 &&
        Math.abs(data[i + 1]! - g!) <= 2 &&
        Math.abs(data[i + 2]! - b!) <= 2
      )
        count++;
    return count;
  }, n);

test('a line is drawn in its colour, dims when another is picked, and goes when deleted', async ({
  page,
}) => {
  await openGame(page);
  await page.evaluate(() => {
    const hw = window.__hw!;
    hw.stepTicks!(60);
    (hw.game as { pause(): void }).pause();
  });
  expect(await inColour(page, 1)).toBe(0);
  await page.evaluate(() => {
    const [a, b, c] = (window.__hw!.world!() as W).stations;
    window.__hw!.queue!({ t: 'line.create', stops: [a!.id, b!.id] });
    window.__hw!.queue!({ t: 'line.create', stops: [b!.id, c!.id] });
  });
  await expect.poll(() => inColour(page, 1)).toBeGreaterThan(200);
  const drawn = await inColour(page, 1);

  await page.keyboard.press('2'); // line 1 dims to 40 %, so none of it is its full colour any more
  await expect.poll(() => inColour(page, 1)).toBeLessThan(drawn / 10);
  await page.keyboard.press('Escape');
  await expect.poll(() => inColour(page, 1)).toBe(drawn);

  const line1 = await page.evaluate(() => (window.__hw!.world!() as W).lines.find((l) => l.slot === 0)!.id);
  await page.evaluate((line) => window.__hw!.queue!({ t: 'line.delete', line }), line1);
  // Its train finishes the leg it is on, then goes to the depot (D-39), fading out on the way (CANVAS-007)
  await page.evaluate(() => window.__hw!.stepTicks!(30 * 10));
  await expect.poll(() => inColour(page, 1)).toBe(0);
});
