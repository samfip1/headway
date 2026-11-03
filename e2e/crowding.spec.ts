// Crowding on the map (CANVAS-009): a crowding station out of view gets an indicator at the edge of the part of the
// map the HUD leaves clear, and a click on it centres the station.
import { expect, openGame, test } from './fixtures';

type S = { id: number; pos: { x: number; y: number }; crowd: number };
type W = { stations: S[]; city: { bounds: { w: number; h: number } } };

test('an indicator points to a crowding station out of view, stays off the HUD, and a click centres it', async ({
  page,
}) => {
  await openGame(page);
  // With no lines, the opening stations fill up. Stop once one is crowding but short of the nudge's 80 %.
  const id = await page.evaluate(() => {
    const hw = window.__hw!;
    (hw.game as { pause(): void }).pause();
    // The real week 1 takes most of the week to fill a station; 8× demand does it in about a minute.
    (hw.world!() as { rules: { demandScale: number } }).rules.demandScale = 8;
    const worst = () => [...(hw.world!() as W).stations].sort((a, b) => b.crowd - a.crowd)[0];
    for (let i = 0; i < 2000 && (worst()?.crowd ?? 0) < 0.3; i++) hw.stepTicks!(10); // none yet at tick 0
    return worst()!.id;
  });
  const station = await page.evaluate((id) => {
    const s = (window.__hw!.world!() as W).stations.find((x) => x.id === id)!;
    return { crowd: s.crowd, ...s.pos };
  }, id);
  expect(station.crowd).toBeGreaterThan(0);
  expect(station.crowd).toBeLessThan(0.8);

  // Zoom in on the far side of the city from it.
  await page.evaluate((s) => {
    const hw = window.__hw!;
    const cam = hw.camera!;
    cam.autoFit = false;
    const { w, h } = (hw.world!() as W).city.bounds;
    cam.zoomAt(cam.w / 2, cam.h / 2, 3);
    cam.centreOn({ x: s.x < w / 2 ? w : 0, y: s.y < h / 2 ? h : 0 });
  }, station);
  await page.waitForFunction((id) => window.__hw!.view!.chevrons.some((c) => c.station === id), id);

  // The alert chip arrives with the next HUD snapshot and grows the top row, which moves the indicator; wait for
  // it, then for the indicator to hold still across two frames.
  await expect(page.getByRole('button', { name: /crowding$/ })).toBeVisible();
  const read = () =>
    page.evaluate(async (id) => {
      const at = () => ({ ...window.__hw!.view!.chevrons.find((c) => c.station === id)! });
      const a = at();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const b = at();
      return a.x === b.x && a.y === b.y ? b : null;
    }, id);
  await expect.poll(read).not.toBeNull();
  const chevron = (await read())!;
  const map = (await page.getByRole('application', { name: 'Metro map' }).boundingBox())!;
  // Clear of every HUD island, tip included.
  const reach = chevron.r * 1.6;
  for (const island of await page.locator('[data-island]').all()) {
    const b = await island.boundingBox();
    if (!b) continue;
    const apart =
      map.x + chevron.x + reach <= b.x ||
      map.x + chevron.x - reach >= b.x + b.width ||
      map.y + chevron.y + reach <= b.y ||
      map.y + chevron.y - reach >= b.y + b.height;
    expect(apart, `indicator overlaps ${await island.innerText()}`).toBe(true);
  }

  await page.mouse.click(map.x + chevron.x, map.y + chevron.y);
  // Centred, as far as the city's edge allows: centring on it again changes nothing. (Not checked through lastHit:
  // Firefox follows the click with a pointer move, whose hover test then finds the map moved under it.)
  const centred = await page.evaluate((s) => {
    const cam = window.__hw!.camera!;
    const before = { x: cam.x, y: cam.y };
    cam.centreOn(s);
    return Math.hypot(cam.x - before.x, cam.y - before.y);
  }, station);
  expect(centred).toBeLessThan(1e-6);
  await expect
    .poll(() => page.evaluate((id) => window.__hw!.view!.chevrons.some((c) => c.station === id), id))
    .toBe(false);
});
