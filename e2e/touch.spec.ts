// Touch on the map (TEST-007): the gestures that only touch has. Every gesture in design spec §10's touch table is
// tested by touch somewhere, mostly next to its mouse twin:
//   draw a line            draw-line.spec   'a touch drag builds a line too'
//   end-tab and leg edits  edit-line.spec   'by touch', all six
//   pinch zoom and pan     input.spec       'a two-finger pinch zooms about its midpoint…'
//   tap a station          input.spec       '50 scattered touch taps on stations…'
//   tap a train            dock-drag.spec   'by touch: a tap opens the train popover…'
//   long press on the dock dock-drag.spec   'by touch: a long press picks things up…'
//   one-finger pan, a second finger mid-draw, turning the phone: here.
// They run with touch on both projects: the phone, and the desktop as a touchscreen laptop.
import type { Page } from '@playwright/test';
import { expect, fingers, openGame, stationsOnPage, swipe, test } from './fixtures';

test.use({ hasTouch: true });

type W = { lines: { stops: number[] }[] };
type Cam = { x: number; y: number; zoom: number; held: boolean };

const cam = (page: Page): Promise<Cam> =>
  page.evaluate(() => {
    const { x, y, zoom, held } = window.__hw!.camera!;
    return { x, y, zoom, held };
  });
const lines = (page: Page) => page.evaluate(() => (window.__hw!.world!() as W).lines.map((l) => l.stops));
/** Waits until the camera has stopped moving (a fit, or a resize): the same for 5 frames running. */
const still = (page: Page) =>
  page.evaluate(async () => {
    const c = window.__hw!.camera!;
    for (let same = 0, last = '', i = 0; same < 5 && i < 300; i++) {
      await new Promise(requestAnimationFrame);
      const now = `${c.x} ${c.y} ${c.zoom} ${c.w} ${c.h}`;
      same = now === last ? same + 1 : 0;
      last = now;
    }
  });

/** A paused game a couple of seconds in, with the camera fixed where it is. */
async function ready(page: Page) {
  await openGame(page);
  await page.evaluate(() => {
    const hw = window.__hw!;
    hw.stepTicks!(60);
    (hw.game as { pause(): void }).pause();
  });
  await still(page); // the opening fit
  await page.evaluate(() => {
    const c = window.__hw!.camera!;
    c.autoFit = c.nudge = false;
  });
}

/** A point on the page over bare map: the canvas is on top there, no station within 60 px, and 80 px clear of the
 *  edges (where the indicators for off-screen stations sit). */
const bareMap = (page: Page) =>
  page.evaluate(() => {
    const hw = window.__hw!;
    const canvas = document.querySelector('canvas')!;
    const box = canvas.getBoundingClientRect();
    const at = (hw.world!() as { stations: { pos: { x: number; y: number } }[] }).stations.map((s) =>
      hw.camera!.worldToScreen(s.pos, { x: 0, y: 0 }),
    );
    for (let y = 80; y < box.height - 80; y += 20)
      for (let x = 80; x < box.width - 80; x += 20)
        if (
          document.elementFromPoint(box.left + x, box.top + y) === canvas &&
          at.every((p) => Math.hypot(p.x - x, p.y - y) > 60)
        )
          return { x: box.left + x, y: box.top + y };
    throw new Error('no bare map on screen');
  });

test('one finger on empty map pans 1:1, and holds the camera while down', async ({ page }) => {
  await ready(page);
  // Zoomed in, so there's room to pan without the edge clamp
  await page.evaluate(() => {
    const c = window.__hw!.camera!;
    c.zoomAt(c.w / 2, c.h / 2, 1.8);
  });
  const from = await bareMap(page);
  const before = await cam(page);
  const touch = await fingers(page);
  await touch('touchStart', from);
  for (let i = 1; i <= 12; i++) await touch('touchMove', { x: from.x + 5 * i, y: from.y - 4 * i });
  expect(await page.evaluate(() => window.__hw!.lastHit)).toEqual({ kind: 'empty' });
  expect((await cam(page)).held).toBe(true);
  await touch('touchEnd');
  const after = await cam(page);
  expect(after.held).toBe(false);
  expect(after.zoom).toBe(before.zoom);
  // The map moved with the finger, 60 px right and 48 up
  expect(after.x).toBeCloseTo(before.x - 60 / before.zoom, 6);
  expect(after.y).toBeCloseTo(before.y + 48 / before.zoom, 6);
  expect(await lines(page)).toEqual([]);
});

test('a second finger mid-draw drops the line and pinches instead', async ({ page }) => {
  await ready(page);
  const [a, b] = await stationsOnPage(page, 2);
  const half = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
  const z0 = (await cam(page)).zoom;
  const touch = await fingers(page);
  await touch('touchStart', a!);
  for (let i = 1; i <= 12; i++)
    await touch('touchMove', { x: a!.x + ((half.x - a!.x) * i) / 12, y: a!.y + ((half.y - a!.y) * i) / 12 });
  expect(await page.evaluate(() => window.__hw!.lastHit)).toEqual({ kind: 'station', id: a!.id });
  // A second finger 40 px off the first, then both spread apart to 80 px
  const other = (d: number) => ({ x: half.x + d, y: half.y });
  await touch('touchStart', half, other(40));
  for (let d = 50; d <= 80; d += 10) await touch('touchMove', half, other(d));
  expect((await cam(page)).zoom).toBeGreaterThan(z0);
  // The first finger then reaches the next station (where it is now, zoomed), the second still down: no line
  const [, b2] = await stationsOnPage(page, 2);
  await touch('touchMove', b2!, other(80));
  await touch('touchEnd');
  expect(await lines(page)).toEqual([]);
});

test('turning the phone: the HUD follows, and a touch lands where it looks both ways up', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'a phone turns; a laptop does not');
  await ready(page);
  // As in play: after a turn the camera fits every station back into view, clear of the HUD
  await page.evaluate(() => (window.__hw!.camera!.autoFit = true));
  const cdp = await page.context().newCDPSession(page);
  const turn = async (landscape: boolean) => {
    // A real turn: the screen's orientation changes as well as the viewport (Pixel 7, 412 × 839 upright)
    const [width, height] = landscape ? [839, 412] : [412, 839];
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 2.625,
      mobile: true,
      screenOrientation: landscape
        ? { type: 'landscapePrimary', angle: 90 }
        : { type: 'portraitPrimary', angle: 0 },
    });
    await expect(page.locator('[data-hud]')).toHaveAttribute(
      'data-layout',
      landscape ? 'landscape' : 'portrait',
    );
    expect(await page.evaluate(() => screen.orientation.type)).toBe(
      landscape ? 'landscape-primary' : 'portrait-primary',
    );
    await still(page); // the canvas takes its new size, and the camera refits
    // The canvas is backed at its new shape (at up to 2× the CSS size, CANVAS-001): not stretched, not blurred
    const [sx, sy] = await page.evaluate(() => {
      const c = document.querySelector('canvas')!;
      const r = c.getBoundingClientRect();
      return [c.width / r.width, c.height / r.height];
    });
    expect(sx).toBeGreaterThanOrEqual(1);
    expect(sy).toBeCloseTo(sx!, 2);
    // …and the stations are on the map, not under the HUD, where a finger can reach them
    const at = await stationsOnPage(page, 3);
    expect(
      await page.evaluate((at) => at.map((p) => document.elementFromPoint(p.x, p.y)?.tagName), at),
    ).toEqual(['CANVAS', 'CANVAS', 'CANVAS']);
    return at;
  };

  // Each line runs from the station pressed to the one let go on (a station on the way joins it, as it should)
  const ends = () =>
    page.evaluate(() => (window.__hw!.world!() as W).lines.map((l) => [l.stops[0], l.stops.at(-1)]));
  const [a, b, c] = await turn(true);
  await swipe(page, [a!, b!]);
  await expect.poll(ends).toEqual([[a!.id, b!.id]]);

  const [, b2, c2] = await turn(false);
  await swipe(page, [c2!, b2!]); // from the station on no line, as a new line
  await expect.poll(ends).toEqual([
    [a!.id, b!.id],
    [c!.id, b!.id],
  ]);
});
