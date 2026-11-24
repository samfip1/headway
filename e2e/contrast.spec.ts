// High Contrast and colour-blind mode (A11Y-002): both switched on live from the pause menu's Settings, then all
// seven lines side by side with the map desaturated. Each line must still read differently from every other, by its
// pattern alone. The greyscale screenshot goes in the report.
import type { Page } from '@playwright/test';
import { expect, openGame, test } from './fixtures';

type Pt = { x: number; y: number };
type Live = {
  stations: { id: number; pos: Pt; waiting: unknown[] }[];
  inv: { lines: number; locos: number; owned: { lines: number } };
  city: { maxLines: number };
  netVersion: number;
  nextId: number;
};

/** Rows of the seven lines (world y), and where each runs from and to (world x). */
const ROWS = [150, 195, 240, 285, 330, 375, 420];
const X0 = 800;
const X1 = 1300;

const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings', exact: true });

/** The canvas along one world row, in greyscale (Rec. 709 luma), sampled once per CSS px between `xa` and `xb`. */
const greyRow = (page: Page, y: number, xa: number, xb: number) =>
  page.evaluate(
    ({ y, xa, xb }) => {
      const cam = window.__hw!.camera!;
      const canvas = document.querySelector('canvas')!;
      const k = canvas.width / canvas.getBoundingClientRect().width;
      const a = cam.worldToScreen({ x: xa, y }, { x: 0, y: 0 });
      const b = cam.worldToScreen({ x: xb, y }, { x: 0, y: 0 });
      const { data } = canvas
        .getContext('2d')!
        .getImageData(Math.round(a.x * k), Math.floor(a.y * k), Math.round((b.x - a.x) * k), 1);
      const out: number[] = [];
      for (let i = 0; i < data.length; i += 4 * Math.round(k))
        out.push(0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!);
      return out;
    },
    { y, xa, xb },
  );

/**
 * How a row reads without colour: "all" or "none" lit, or the lengths of its whole lit and dark runs (the ones cut by
 * the ends left out), in 3 px steps.
 */
function shapeOf(grey: number[]): string {
  const lit = grey.map((v) => v > 45);
  if (lit.every(Boolean)) return 'all';
  if (!lit.some(Boolean)) return 'none';
  const runs: string[] = [];
  let start = lit.indexOf(!lit[0]);
  for (let i = start + 1; i <= lit.length; i++)
    if (i === lit.length || lit[i] !== lit[start]) {
      if (i < lit.length) runs.push(`${lit[start] ? 'on' : 'off'}${Math.round((i - start) / 3)}`);
      start = i;
    }
  return [...new Set(runs)].sort().join(',');
}

test('High Contrast and colour-blind mode: seven lines told apart in greyscale', async ({ page }, info) => {
  await openGame(page);
  await page.keyboard.press('Escape');
  await page.getByRole('dialog', { name: 'Paused' }).getByRole('button', { name: 'Settings' }).click();
  await settings(page).getByRole('tab', { name: 'Accessibility' }).click();
  await settings(page).getByText('Colour-blind mode').click();
  await settings(page).getByRole('tab', { name: 'Display' }).click();
  await settings(page).getByText('High contrast').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'contrast');
  // Live, before the dialogs close: every line patterned and numbered at any zoom
  const aids = await page.evaluate(() => [window.__hw!.view!.patterns, window.__hw!.view!.numerals]);
  expect(aids).toEqual([true, true]);
  await settings(page).getByRole('button', { name: 'Done' }).click();
  await page.getByRole('dialog', { name: 'Paused' }).getByRole('button', { name: 'Resume' }).click();

  await page.evaluate(
    ({ ROWS, X0, X1 }) => {
      const hw = window.__hw!;
      hw.stepTicks!(5);
      (hw.game as { pause(): void }).pause();
      const w = hw.world!() as unknown as Live; // test setup only: two stations per row, the rest out of the way
      w.city = { ...w.city, maxLines: 7 };
      while (w.stations.length < 2 * ROWS.length)
        w.stations.push({ ...structuredClone(w.stations[0]!), id: w.nextId++, waiting: [] });
      w.stations.forEach((s, i) => {
        const row = ROWS[i >> 1];
        s.pos = row === undefined ? { x: 1500, y: 900 } : { x: i & 1 ? X1 : X0, y: row };
        s.waiting = [];
      });
      w.netVersion++;
      w.inv.lines = w.inv.owned.lines = 7;
      w.inv.locos = 0; // no trains over the lines
      ROWS.forEach((_, r) =>
        hw.queue!({ t: 'line.create', stops: [w.stations[2 * r]!.id, w.stations[2 * r + 1]!.id] }),
      );
      const cam = hw.camera as unknown as { autoFit: boolean; x: number; y: number; zoom: number };
      cam.autoFit = false;
      Object.assign(cam, { x: (X0 + X1) / 2, y: (ROWS[0]! + ROWS.at(-1)!) / 2, zoom: 1 });
    },
    { ROWS, X0, X1 },
  );
  await expect
    .poll(() => page.evaluate(() => (window.__hw!.world!() as { lines: unknown[] }).lines.length))
    .toBe(7);
  await page.waitForTimeout(600); // the lines draw in

  await page.evaluate(() => (document.documentElement.style.filter = 'grayscale(1)')); // the page, HUD and all
  await info.attach('High Contrast, colour-blind mode, desaturated', {
    body: await page.screenshot(),
    contentType: 'image/png',
  });

  // Centre, on the rails of a double line, and just past a plain line's edge (where sleepers still show)
  const shapes: string[] = [];
  for (const y of ROWS) {
    const rows = await Promise.all([0, 3, 6].map((d) => greyRow(page, y + d, 950, 1150)));
    shapes.push(rows.map(shapeOf).join(' | '));
  }
  info.annotations.push({ type: 'shapes', description: shapes.join('\n') });
  expect(new Set(shapes).size, shapes.join('\n')).toBe(7);
  expect(shapes[0]).toBe('all | all | none'); // Ember, solid: the only plain line
});
