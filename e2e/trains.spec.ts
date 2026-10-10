// Trains on the canvas (CANVAS-007): the live game draws a train where the sim has it. The line is 7 units wide and
// a car 12, so a point 5 units off the track is the line's colour beside a train, and plain map further along.
import type { Page } from '@playwright/test';
import { expect, openGame, test } from './fixtures';

type Pt = { x: number; y: number };
type Live = {
  stations: { id: number; pos: Pt; waiting: unknown[] }[];
  trains: { dist: number }[];
  netVersion: number;
  nextId: number;
};

/** The colour on screen at a CSS-pixel point. */
async function pixel(page: Page, p: Pt): Promise<number[]> {
  const png = await page.screenshot({
    clip: { x: Math.round(p.x), y: Math.round(p.y), width: 1, height: 1 },
  });
  return page.evaluate(async (b64) => {
    const img = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))])); // not fetch: the CSP (RELEASE-002);
    const c = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
    c.drawImage(img, 0, 0);
    return Array.from(c.getImageData(0, 0, 1, 1).data.slice(0, 3));
  }, png.toString('base64'));
}
const far = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));

test('a running train is drawn on its line, where the sim has it', async ({ page }) => {
  await openGame(page);
  const { x, line } = await page.evaluate(() => {
    const hw = window.__hw!;
    hw.stepTicks!(60);
    (hw.game as { pause(): void }).pause();
    const w = hw.world!() as unknown as Live; // test setup only: two stations on Verrow's east bank, the rest away
    w.stations.forEach(
      (s, i) => (s.pos = i < 2 ? { x: 800 + 300 * i, y: 400 } : { x: 150 + 60 * i, y: 900 }),
    );
    w.netVersion++;
    hw.queue!({ t: 'line.create', stops: [w.stations[0]!.id, w.stations[1]!.id] });
    hw.stepTicks!(60); // past its first stop's wait, and under way
    const t = w.trains[0]!;
    const cam = hw.camera as unknown as { autoFit: boolean; x: number; y: number; zoom: number };
    cam.autoFit = false;
    Object.assign(cam, { x: 800 + t.dist, y: 400, zoom: 3 });
    const hex = getComputedStyle(document.documentElement).getPropertyValue('--line-1').trim();
    return { x: 800 + t.dist, line: [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) };
  });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const at = (wx: number, wy: number) =>
    page.evaluate(({ wx, wy }) => window.__hw!.camera!.worldToScreen({ x: wx, y: wy }, { x: 0, y: 0 }), {
      wx,
      wy,
    });
  // Drawn within a tick of where the sim has it: aim 1.4 units back, well inside the 26-unit car
  const beside = await pixel(page, await at(x - 1.4, 400 - 5));
  const further = await pixel(page, await at(x + 60, 400 - 5));
  expect(far(beside, line)).toBeLessThan(24);
  expect(far(further, line)).toBeGreaterThan(60);
});
