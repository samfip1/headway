// Pointer input on the map (INPUT-001): drag pans 1:1, wheel and pinch zoom about the cursor or fingers, nothing
// leaks to the page, and auto-fit never moves the camera during a drag or within 4 s of the last pan or zoom.
import type { Page } from '@playwright/test';
import { expect, fingers, newGame, openGame, openMenu, test } from './fixtures';

type Cam = { x: number; y: number; zoom: number; held: boolean };
const cam = (page: Page): Promise<Cam> =>
  page.evaluate(() => {
    const c = window.__hw!.camera!;
    return { x: c.x, y: c.y, zoom: c.zoom, held: c.held };
  });
/** The world point under a canvas-local point. */
const worldAt = (page: Page, x: number, y: number) =>
  page.evaluate(([x, y]) => window.__hw!.camera!.screenToWorld({ x: x!, y: y! }, { x: 0, y: 0 }), [x, y]);

/** Waits until the camera has stopped moving (the opening auto-fit): two reads 250 ms apart agree. */
async function settled(page: Page): Promise<Cam> {
  let prev = await cam(page);
  for (;;) {
    await page.waitForTimeout(250);
    const now = await cam(page);
    if (now.x === prev.x && now.y === prev.y && now.zoom === prev.zoom) return now;
    prev = now;
  }
}

/** The canvas box in page coordinates. */
const mapBox = async (page: Page) =>
  (await page.getByRole('application', { name: 'Metro map' }).boundingBox())!;

const pageUnmoved = (page: Page) => page.evaluate(() => [scrollX, scrollY, visualViewport?.scale ?? 1]);

/** Test setup: zooms the camera about a canvas-local point through the hook. */
const zoomBy = (page: Page, x: number, y: number, factor: number) =>
  page.evaluate(([x, y, f]) => window.__hw!.camera!.zoomAt(x!, y!, f!), [x, y, factor]);

/** Zooms in about the centre, so there is room to pan without the edge clamp. */
async function zoomIn(page: Page, factor = 1.8) {
  const b = await mapBox(page);
  await zoomBy(page, Math.round(b.width / 2), Math.round(b.height / 2), factor);
}

test.describe('map input', () => {
  test.beforeEach(async ({ page }) => {
    await openGame(page);
    await settled(page);
  });

  test('a mouse drag on empty map pans 1:1 and holds the camera while down', async ({ page }) => {
    await zoomIn(page);
    const b = await mapBox(page);
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    const before = await cam(page);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 40, { steps: 5 });
    await page.mouse.move(x + 120, y + 80, { steps: 5 });
    expect((await cam(page)).held).toBe(true);
    await page.mouse.up();
    const after = await cam(page);
    expect(after.held).toBe(false);
    expect(after.zoom).toBe(before.zoom);
    expect(after.x).toBeCloseTo(before.x - 120 / before.zoom, 6);
    expect(after.y).toBeCloseTo(before.y - 80 / before.zoom, 6);
  });

  test('the wheel zooms about the cursor, and ctrl+wheel never zooms or scrolls the page', async ({
    page,
  }) => {
    await zoomIn(page); // zoomed out, a phone shows more than the city and the edge clamp recentres the view
    const b = await mapBox(page);
    // Whole pixels: browsers round event coordinates, and half a pixel shows up in the comparison.
    const local = { x: Math.round(b.width / 2) + 40, y: Math.round(b.height / 2) - 30 };
    const fixed = await worldAt(page, local.x, local.y);
    const z0 = (await cam(page)).zoom;
    await page.mouse.move(b.x + local.x, b.y + local.y);
    await page.mouse.wheel(0, -300);
    await expect.poll(async () => (await cam(page)).zoom).toBeGreaterThan(z0);
    const still = await worldAt(page, local.x, local.y);
    expect(still.x).toBeCloseTo(fixed.x, 6);
    expect(still.y).toBeCloseTo(fixed.y, 6);

    const z1 = (await cam(page)).zoom;
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, 40); // a trackpad pinch-out arrives as ctrl+wheel
    await page.keyboard.up('Control');
    await expect.poll(async () => (await cam(page)).zoom).toBeLessThan(z1);
    await page.mouse.wheel(0, 600);
    expect(await pageUnmoved(page)).toEqual([0, 0, 1]);
  });

  test('auto-fit waits while the pointer is down and for 4 s after the last pan', async ({ page }) => {
    test.slow();
    // All the way in at a corner: the opening stations sit near the city centre (MAP-002), so they all leave the
    // view and auto-fit wants to bring them back. Zooming at the centre could keep them all in view on some seeds.
    const b = await mapBox(page);
    await zoomBy(page, b.width - 20, b.height - 20, 20);
    expect((await cam(page)).zoom).toBe(3);
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 30, y, { steps: 3 });
    const held = await cam(page);
    await page.waitForTimeout(5000); // longer than the 4 s auto-fit delay, still holding
    expect(await cam(page)).toEqual(held);
    await page.mouse.up();
    const released = await cam(page);
    await page.waitForTimeout(3500);
    expect(await cam(page)).toEqual(released);
    // …and then it does bring the stations back (panning, or zooming out if they don't fit), so the waits above
    // really were holding it back.
    await expect.poll(async () => cam(page), { timeout: 4000 }).not.toEqual(released);
  });
});

test('a two-finger pinch zooms about its midpoint and pans with it (touch)', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch through CDP needs the phone');
  await openGame(page);
  await settled(page);
  await zoomIn(page); // room to pan without the edge clamp
  const b = await mapBox(page);
  const cx = Math.round(b.x + b.width / 2);
  const cy = Math.round(b.y + b.height / 2);
  const set = await fingers(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', spread: number, shift = 0) =>
    type === 'touchEnd'
      ? set(type)
      : set(type, { x: cx - spread + shift, y: cy }, { x: cx + spread + shift, y: cy });
  const z0 = (await cam(page)).zoom;
  const fixed = await worldAt(page, cx - b.x, cy - b.y);
  await touch('touchStart', 40);
  for (let s = 44; s <= 60; s += 4) await touch('touchMove', s, s - 40); // spread ×1.5, midpoint +20 px
  expect((await cam(page)).held).toBe(true);
  await touch('touchEnd', 0);
  const after = await cam(page);
  expect(after.held).toBe(false);
  expect(z0 * 1.5).toBeLessThan(3);
  expect(after.zoom).toBeCloseTo(z0 * 1.5, 6);
  // The world point that was under the midpoint is under the moved midpoint now.
  const under = await worldAt(page, cx + 20 - b.x, cy - b.y);
  expect(under.x).toBeCloseTo(fixed.x, 4);
  expect(under.y).toBeCloseTo(fixed.y, 4);
  expect(await pageUnmoved(page)).toEqual([0, 0, 1]);
});

test('a hovering mouse marks the station under it, and moving off it clears the mark (CANVAS-005)', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'touch has no hover');
  await openGame(page);
  await page.evaluate(() => {
    window.__hw!.stepTicks!(60);
    (window.__hw!.game as { pause(): void }).pause();
  });
  await settled(page);
  const b = await mapBox(page);
  const s = await page.evaluate(() => {
    const st = (window.__hw!.world!() as { stations: { id: number; pos: { x: number; y: number } }[] })
      .stations[0]!;
    return { id: st.id, ...window.__hw!.camera!.worldToScreen(st.pos, { x: 0, y: 0 }) };
  });
  const hover = () => page.evaluate(() => window.__hw!.view!.hover);
  await page.mouse.move(b.x + s.x + 6, b.y + s.y - 4);
  await expect.poll(hover).toBe(s.id);
  await page.mouse.move(b.x + b.width - 10, b.y + b.height / 2); // the empty right edge of the opening view
  await expect.poll(hover).toBeNull();
});

// The first frame runs before the canvas's ResizeObserver reports; a camera that thought the view was 1×1 then
// fitted the opening stations into it, snapped to the minimum zoom and, since auto-fit only zooms out, stayed there.
test('the camera has the canvas size from the start, so early stations never fit to the minimum zoom', async ({
  page,
}) => {
  await openMenu(page);
  await newGame(page);
  // At the first moment the game exists: read the camera's idea of the view, and add stations straight away.
  const size = await page.waitForFunction(() => {
    const hw = window.__hw!;
    if (!hw.game) return null;
    hw.stepTicks!(60);
    return [hw.camera!.w, hw.camera!.h];
  });
  const b = await mapBox(page);
  expect(await size.jsonValue()).toEqual([Math.round(b.width), Math.round(b.height)]);
  expect((await settled(page)).zoom).toBeGreaterThan(0.6);
});

// INPUT-002's acceptance test asks for 50 manual taps on a phone. This is the automated stand-in (D-68): real
// touch taps through the whole input path, each scattered like a fingertip (Gaussian, σ = 9 CSS px ≈ 1.5 mm).
test('50 scattered touch taps on stations hit them at least 98 % of the time', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch taps need a touch device');
  await openGame(page);
  // The opening view at default zoom. Paused, so no station appears and auto-fit has nothing new to chase between
  // reading a position and tapping it.
  await page.evaluate(() => {
    window.__hw!.stepTicks!(60); // the opening stations arrive with the first tick
    (window.__hw!.game as { pause(): void }).pause();
  });
  await settled(page);
  const b = await mapBox(page);
  // Every HUD island, 30 px wider all round: a station under one can't be tapped (on phones the top bar is two or
  // three rows deep since UI-010).
  const islands = [];
  for (const el of await page.locator('[data-island]').all()) {
    const r = await el.boundingBox();
    if (r)
      islands.push({
        x0: r.x - b.x - 30,
        y0: r.y - b.y - 30,
        x1: r.x - b.x + r.width + 30,
        y1: r.y - b.y + r.height + 30,
      });
  }
  let seed = 20261201;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) + 0.5) / 4294967296;
  const gauss = () => Math.sqrt(-2 * Math.log(rand())) * Math.cos(2 * Math.PI * rand());
  let hits = 0;
  for (let i = 0; i < 50; i++) {
    // Stations on screen right now, clear of the edges and the HUD.
    const targets = await page.evaluate(
      ({ w, h, islands }) => {
        const c = window.__hw!.camera!;
        const ws = window.__hw!.world!() as { stations: { id: number; pos: { x: number; y: number } }[] };
        return ws.stations
          .map((s) => ({ id: s.id, ...c.worldToScreen(s.pos, { x: 0, y: 0 }) }))
          .filter((p) => p.x > 30 && p.y > 30 && p.x < w - 30 && p.y < h - 30)
          .filter((p) => !islands.some((i) => p.x > i.x0 && p.x < i.x1 && p.y > i.y0 && p.y < i.y1));
      },
      { w: b.width, h: b.height, islands },
    );
    expect(targets.length).toBeGreaterThan(0);
    const t = targets[i % targets.length]!;
    await page.evaluate(() => delete window.__hw!.lastHit);
    await page.touchscreen.tap(b.x + t.x + 9 * gauss(), b.y + t.y + 9 * gauss());
    const hit = await page.evaluate(() => window.__hw!.lastHit);
    if (hit?.kind === 'station' && hit.id === t.id) hits++;
  }
  expect(hits).toBeGreaterThanOrEqual(49);
});
