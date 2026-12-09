// Smoke test (SETUP-005), screen navigation and crash recovery (UI-005, D-54), and canvas sizing (CANVAS-001, D-55).
// Runs against the production build with VITE_TEST_HOOK=1, on every project in playwright.config.ts.
import type { Page } from '@playwright/test';
import { hashWorld } from '../src/sim/hash';
import type { World } from '../src/sim/types';
import { KEY } from '@/persist/settings';
import { expect, openGame, openMenu, test } from './fixtures';

/**
 * Waits until the canvas backing store is CSS size × min(dpr, cap): CANVAS-001's rule (D-55). The cap is Auto
 * quality's to start with, 1.5 on a touch device and 2 elsewhere (PERF-005), unless the test sets one.
 */
async function expectCanvasSized(page: Page, cap?: number) {
  const canvas = page.getByRole('application', { name: 'Metro map' });
  const off = () =>
    canvas.evaluate((c: HTMLCanvasElement, cap) => {
      const s = Math.min(devicePixelRatio, cap ?? (matchMedia('(pointer: coarse)').matches ? 1.5 : 2));
      return [c.width - Math.round(c.clientWidth * s), c.height - Math.round(c.clientHeight * s)];
    }, cap);
  await expect.poll(off).toEqual([0, 0]);
}

const nextFrames = (page: Page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

test('the app loads with the right title', async ({ page }) => {
  await openMenu(page);
  await expect(page).toHaveTitle('Broken on purpose');
});

test('menu to game, then the browser back button returns through City Select to the menu', async ({
  page,
}) => {
  await openGame(page);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Choose a city' })).toBeVisible();
  await page.waitForFunction(() => !window.__hw?.game); // the game was disposed
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Linesmith' })).toBeVisible();
});

test('a screen crash shows the notice, and "Return to menu" recovers', async ({ page, errors }) => {
  await openGame(page);
  await page.evaluate(() => window.__hw!.crash!());
  await expect(page.getByRole('alert')).toContainText('This screen crashed');
  await page.getByRole('button', { name: 'Return to menu' }).click();
  await expect(page.getByRole('heading', { name: 'Linesmith' })).toBeVisible();
  expect(errors.join('\n')).toContain('[Linesmith] crashed while rendering'); // Firefox logs the error as just "Error"
  errors.length = 0; // these errors were expected
});

for (const dpr of [1, 2, 3]) {
  test.describe(`at a device pixel ratio of ${dpr}`, () => {
    test.use({ deviceScaleFactor: dpr });

    test('the canvas backing store is CSS size × min(dpr, Auto’s cap)', async ({ page }) => {
      await openGame(page);
      expect(await page.evaluate(() => devicePixelRatio)).toBe(dpr);
      await expectCanvasSized(page);
    });
  });
}

test.describe('at a device pixel ratio of 2', () => {
  test.use({ deviceScaleFactor: 2 });

  test('one-device-pixel lines stay one pixel wide on screen', async ({ page }) => {
    // High, so a phone's canvas is at device pixels too: Auto starts phones at 1.5 (PERF-005)
    await page.addInitScript((k) => localStorage.setItem(k, JSON.stringify({ v: 1, quality: 'high' })), KEY);
    await openGame(page);
    await expectCanvasSized(page, 3); // a resize clears the canvas and moves its middle
    // White hairlines on a black square in the middle of the canvas, redrawn after every game frame (D-59).
    const N = 40;
    const LINES = [10, 20, 30];
    const clip = await page.evaluate(
      ({ N, LINES }) => {
        const canvas = document.querySelector('canvas')!;
        const ctx = canvas.getContext('2d')!;
        const ox = 2 * Math.floor(canvas.width / 4); // even, so the square starts on a whole CSS pixel
        const oy = 2 * Math.floor(canvas.height / 4);
        const draw = () => {
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.fillStyle = 'black';
          ctx.fillRect(ox, oy, N, N);
          ctx.fillStyle = 'white';
          for (const d of LINES) {
            ctx.fillRect(ox + d, oy, 1, N);
            ctx.fillRect(ox, oy + d, N, 1);
          }
          ctx.restore();
          requestAnimationFrame(draw);
        };
        requestAnimationFrame(draw);
        const r = canvas.getBoundingClientRect();
        return { x: r.left + ox / 2, y: r.top + oy / 2, width: N / 2, height: N / 2 };
      },
      { N, LINES },
    );
    await nextFrames(page);
    const png = await page.screenshot({ clip });
    // Decode the screenshot in the page: no PNG library needed.
    const { w, data } = await page.evaluate(async (b64) => {
      const img = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))])); // not fetch: the CSP (RELEASE-002);
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      return { w: img.width, data: Array.from(g.getImageData(0, 0, img.width, img.height).data) };
    }, png.toString('base64'));
    expect(w).toBe(N);
    // Each screenshot pixel is pure black or pure white, white exactly on the lines. Resampling would blur them.
    const wrong: string[] = [];
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const v = data[(y * N + x) * 4]!;
        const white = LINES.includes(x) || LINES.includes(y);
        if (white ? v < 240 : v > 15) wrong.push(`(${x},${y})=${v}`);
      }
    expect(wrong).toEqual([]);
  });
});

test('the browser hashes a live world exactly as Node does (CORE-004)', async ({ page }) => {
  await openGame(page);
  await page.evaluate(() => window.__hw!.stepTicks!(600));
  // One evaluate, so the world and its hash are from the same tick.
  const { world, hash } = await page.evaluate(() => ({
    world: window.__hw!.world!(),
    hash: window.__hw!.hash!(),
  }));
  expect((world as World).stations.length).toBeGreaterThan(0);
  expect(hashWorld(world as World)).toBe(hash);
});
