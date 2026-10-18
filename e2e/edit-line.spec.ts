// The edit-line tool (INPUT-004): every gesture, by mouse on every project and by touch on mobile Chromium, checked
// by the stops the live world ends up with.
import type { Page } from '@playwright/test';
import { drag as mouseDrag, expect, openGame, swipe, test } from './fixtures';

type Pt = { x: number; y: number };
type Station = { id: number; pos: Pt; waiting: unknown[] };
type Live = {
  stations: Station[];
  lines: { stops: number[]; loop: boolean }[];
  netVersion: number;
  nextId: number;
};
type Cam = {
  autoFit: boolean;
  fit(b: { x0: number; y0: number; x1: number; y1: number }): void;
  worldToScreen(p: Pt, out: Pt): Pt;
};

// A row of four stations on Verrow's east bank, and one above the second:
//             E (900,300)
// A (800,400) ─ B (900,400) ─ C (1000,400) ─ D (1100,400)
const PLACES = { A: [800, 400], B: [900, 400], C: [1000, 400], D: [1100, 400], E: [900, 300] } as const;
type Name = keyof typeof PLACES;

/** A paused game with the five stations in place (and any others well away), the camera fixed on them, and a line. */
async function ready(page: Page, line: Name[]) {
  await openGame(page);
  const ids = await page.evaluate(
    ({ places, line }) => {
      const hw = window.__hw!;
      hw.stepTicks!(60);
      (hw.game as { pause(): void }).pause();
      const w = hw.world!() as unknown as Live; // test setup only: the live world
      const names = Object.keys(places);
      while (w.stations.length < names.length)
        w.stations.push({ ...structuredClone(w.stations[0]!), id: w.nextId++, waiting: [] });
      const ids: Record<string, number> = {};
      w.stations.forEach((s, i) => {
        const p = places[names[i] as keyof typeof places];
        s.pos = p ? { x: p[0], y: p[1] } : { x: 150 + 60 * i, y: 900 };
        if (p) ids[names[i]!] = s.id;
      });
      w.netVersion++;
      const cam = hw.camera as unknown as Cam;
      cam.autoFit = false;
      cam.fit({ x0: 800, y0: 300, x1: 1100, y1: 400 });
      hw.queue!({ t: 'line.create', stops: line.map((n) => ids[n]!) });
      return ids;
    },
    { places: PLACES, line },
  );
  await page.evaluate(() => new Promise(requestAnimationFrame));
  return ids as Record<Name, number>;
}

/** A world point on the page. */
const onPage = (page: Page, x: number, y: number) =>
  page.evaluate(
    ({ x, y }) => {
      const box = document.querySelector('canvas')!.getBoundingClientRect();
      const p = (window.__hw!.camera as unknown as Cam).worldToScreen({ x, y }, { x: 0, y: 0 });
      return { x: p.x + box.left, y: p.y + box.top };
    },
    { x, y },
  );

/** Press at the first world point and drag through the rest, by mouse or by touch, 12 steps a stretch. */
async function drag(page: Page, input: 'mouse' | 'touch', ...world: [number, number][]) {
  const pts = await Promise.all(world.map(([x, y]) => onPage(page, x, y)));
  await (input === 'mouse' ? mouseDrag(page, pts) : swipe(page, pts));
}

const line = (page: Page) =>
  page.evaluate(() => {
    const l = (window.__hw!.world!() as unknown as Live).lines[0];
    return l && { stops: l.stops, loop: l.loop };
  });

for (const input of ['mouse', 'touch'] as const) {
  test.describe(`by ${input}`, () => {
    test.beforeEach(({ isMobile }) => {
      test.skip(input === 'touch' && !isMobile, 'touch drags go through CDP on the phone');
    });

    test('dragging the end tab over two stations extends the line through both', async ({ page }) => {
      const id = await ready(page, ['A', 'B']);
      await drag(page, input, [922, 400], [1000, 400], [1100, 400]);
      await expect.poll(() => line(page)).toEqual({ stops: [id.A, id.B, id.C, id.D], loop: false });
    });

    test('dragging the end tab back along the line shortens it', async ({ page }) => {
      const id = await ready(page, ['A', 'B', 'C', 'D']);
      await drag(page, input, [1122, 400], [900, 400]);
      await expect.poll(() => line(page)).toEqual({ stops: [id.A, id.B], loop: false });
    });

    test('dragging the end tab back onto the other terminus deletes the line', async ({ page }) => {
      await ready(page, ['A', 'B', 'C']);
      await drag(page, input, [1022, 400], [800, 400]);
      await expect.poll(() => line(page)).toBeUndefined();
    });

    test('dragging the end tab onto the other terminus closes a loop', async ({ page }) => {
      const id = await ready(page, ['A', 'B', 'E']);
      await drag(page, input, [900, 278], [800, 400]);
      await expect.poll(() => line(page)).toEqual({ stops: [id.A, id.B, id.E], loop: true });
    });

    test('dropping a leg on a station off the line inserts it', async ({ page }) => {
      const id = await ready(page, ['A', 'B']);
      await drag(page, input, [850, 400], [880, 340], [900, 300]);
      await expect.poll(() => line(page)).toEqual({ stops: [id.A, id.E, id.B], loop: false });
    });

    test('dropping a leg on the stop beyond it skips the stop between, removing it', async ({ page }) => {
      const id = await ready(page, ['A', 'B', 'C']);
      await drag(page, input, [850, 400], [950, 430], [1000, 400]);
      await expect.poll(() => line(page)).toEqual({ stops: [id.A, id.C], loop: false });
    });
  });
}

test('a refused step is explained, and Esc drops the edit', async ({ page }) => {
  const id = await ready(page, ['A', 'B', 'C', 'D']);
  // The A–B leg carried onto D, two stops further on
  const [leg, d] = await Promise.all([onPage(page, 850, 400), onPage(page, 1100, 400)]);
  await page.mouse.move(leg.x, leg.y);
  await page.mouse.down();
  await page.mouse.move(d.x, d.y, { steps: 12 });
  await expect(page.getByRole('status').filter({ hasText: 'Already on this line' })).toHaveText(
    'Already on this line',
  ); // read out
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(await line(page)).toEqual({ stops: [id.A, id.B, id.C, id.D], loop: false });
});
