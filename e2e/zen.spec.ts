// Zen (MODE-002): picked in City Select, it has no score and goes to 8×. Its station tool adds a station where it's
// tapped, a line can be drawn to it, it can be dragged somewhere else with the line following, and it can't be
// removed while the line stops there. A reload carries on in Zen.
import type { Page } from '@playwright/test';
import { standsAt } from '../src/sim/map';
import type { World } from '../src/sim/types';
import { drag, expect, openMenu, openPanel, stationsOnPage, test } from './fixtures';

type Pt = { x: number; y: number };
const world = (page: Page) => page.evaluate(() => window.__hw!.world!() as World);
const onPage = (page: Page, p: Pt) =>
  page.evaluate((p) => {
    const box = document.querySelector('canvas')!.getBoundingClientRect();
    const s = window.__hw!.camera!.worldToScreen(p, { x: 0, y: 0 });
    return { x: s.x + box.left, y: s.y + box.top };
  }, p);
/** A point a station could stand on, `r` world units from `at`, clear of the HUD. */
async function freeNear(page: Page, w: World, at: Pt, r: number) {
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [0.7, 0.7],
    [-0.7, 0.7],
    [0.7, -0.7],
    [-0.7, -0.7],
  ]) {
    const p = { x: at.x + dx! * r, y: at.y + dy! * r };
    if (!standsAt(w, p)) continue;
    const s = await onPage(page, p);
    const under = await page.evaluate((s) => document.elementFromPoint(s.x, s.y)?.tagName, s);
    if (under === 'CANVAS') return { world: p, screen: s };
  }
  throw new Error('no free point');
}
const settle = (page: Page) => page.waitForTimeout(800); // the camera eases to fit a new station

test('Zen: no score, 8×, add a station, draw a line to it, move it, and it stays while the line does', async ({
  page,
}) => {
  await openMenu(page);
  await page.getByRole('button', { name: 'New game' }).click();
  await page.getByLabel('Mode').selectOption('zen');
  await page.getByRole('button', { name: 'Start Verrow' }).click();
  await page.waitForFunction(() => (window.__hw?.world?.() as World | undefined)?.stations.length === 3);
  await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeVisible();
  const hud = page.locator('[data-hud]');
  await expect(hud.getByText('Zen', { exact: true })).toBeVisible();
  await expect(hud).not.toContainText('delivered');

  await openPanel(page, 'Zen');
  await expect(page.getByRole('radio', { name: '8×', exact: true })).toBeAttached();
  await page.getByRole('radio', { name: 'Pause', exact: true }).check({ force: true });
  await page.getByRole('radio', { name: 'Add', exact: true }).check({ force: true });
  await page.getByRole('radio', { name: 'Hospital', exact: true }).check({ force: true });
  await settle(page);

  let w = await world(page);
  const spot = await freeNear(page, w, w.stations[0]!.pos, 100);
  await page.mouse.click(spot.screen.x, spot.screen.y);
  await expect.poll(async () => (await world(page)).stations.length).toBe(4);
  w = await world(page);
  const added = w.stations.at(-1)!;
  expect(added.symbol).toBe('hos');
  expect(Math.hypot(added.pos.x - spot.world.x, added.pos.y - spot.world.y)).toBeLessThan(2); // a pixel's rounding

  // Off, the map draws lines again
  await page.getByRole('radio', { name: 'Off', exact: true }).check({ force: true });
  await settle(page);
  const [first] = await stationsOnPage(page, 1);
  await drag(page, [first!, await onPage(page, added.pos)]);
  await expect.poll(async () => (await world(page)).lines[0]?.stops).toEqual([w.stations[0]!.id, added.id]);

  // Move it: the line goes with it
  await page.getByRole('radio', { name: 'Move', exact: true }).check({ force: true });
  w = await world(page);
  const to = await freeNear(page, w, added.pos, 100);
  await drag(page, [await onPage(page, added.pos), to.screen]);
  await expect
    .poll(async () => {
      const p = (await world(page)).stations.at(-1)!.pos;
      return Math.hypot(p.x - to.world.x, p.y - to.world.y);
    })
    .toBeLessThan(2);
  expect((await world(page)).lines[0]!.stops).toContain(added.id);

  // Remove: not while the line stops there
  await page.getByRole('radio', { name: 'Remove', exact: true }).check({ force: true });
  await settle(page);
  const now = await onPage(page, to.world);
  await page.mouse.click(now.x, now.y);
  await expect(page.getByRole('status').filter({ hasText: 'Take its lines off it first' })).toBeAttached();
  expect((await world(page)).stations).toHaveLength(4);

  // The save keeps the mode: after a reload it's still Zen, with the station it was given
  await page.reload();
  await expect(hud.getByText('Zen', { exact: true })).toBeVisible();
  expect((await world(page)).stations.find((s) => s.id === added.id)?.symbol).toBe('hos');
});
