// Drag and drop (INPUT-005): from the dock onto the map by mouse on every project and by a long press on mobile
// Chromium, a running train onto another line, and the drops that can't happen, checked in the live world. Then
// the train popover and the dock as a way back to the depot (INPUT-007).
import type { Page } from '@playwright/test';
import { expect, openGame, openPanel, scan, swipe, test } from './fixtures';

type Pt = { x: number; y: number };
type Stock = 'locos' | 'cars' | 'interchanges' | 'lines';
type Live = {
  stations: { id: number; pos: Pt; waiting: unknown[]; interchange: boolean; symbol: string }[];
  lines: { id: number }[];
  trains: {
    id: number;
    line: number;
    dist: number;
    cars: number;
    kind?: 'bullet';
    riders: unknown[];
    pending?: { kind: string; line?: number; near?: number };
  }[];
  inv: Record<Stock, number> & { owned: Record<Stock, number> };
  netVersion: number;
  nextId: number;
};
type Cam = { autoFit: boolean; fit(b: { x0: number; y0: number; x1: number; y1: number }): void };

// Two lines on Verrow's east bank, A ─ B and C ─ D, and E on no line:
//             E (900,300)
// A (800,400) ─ B (900,400)   C (1000,400) ─ D (1100,400)
const PLACES = { A: [800, 400], B: [900, 400], C: [1000, 400], D: [1100, 400], E: [900, 300] } as const;
type Name = keyof typeof PLACES;

/** A paused game with the stations in place, the camera fixed on them, both lines, and one of everything to drag. */
async function ready(page: Page) {
  await openGame(page);
  await openPanel(page, 'Stock'); // before the fit, so the open panel is allowed for
  const ids = await page.evaluate((places) => {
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
    for (const k of ['locos', 'cars', 'interchanges', 'lines'] as const) {
      w.inv[k] += 2; // two lines' worth and one of each to spare
      w.inv.owned[k] += 2;
    }
    const cam = hw.camera as unknown as Cam;
    cam.autoFit = false;
    cam.fit({ x0: 800, y0: 300, x1: 1100, y1: 400 });
    hw.queue!({ t: 'line.create', stops: [ids.A!, ids.B!] });
    hw.queue!({ t: 'line.create', stops: [ids.C!, ids.D!] });
    return ids;
  }, PLACES);
  await page.evaluate(() => new Promise(requestAnimationFrame));
  return ids as Record<Name, number>;
}

const live = (page: Page) => page.evaluate(() => structuredClone(window.__hw!.world!()) as unknown as Live);
const dropView = (page: Page) =>
  page.evaluate(() => (window.__hw!.view as unknown as { drop?: { ok: boolean } | null }).drop ?? null);
const item = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Stock' }).getByRole('button', { name: new RegExp(`^${name}, `) });

/** A world point on the page. */
const onPage = (page: Page, [x, y]: readonly [number, number]) =>
  page.evaluate(
    ({ x, y }) => {
      const box = document.querySelector('canvas')!.getBoundingClientRect();
      const p = window.__hw!.camera!.worldToScreen({ x, y }, { x: 0, y: 0 });
      return { x: p.x + box.left, y: p.y + box.top };
    },
    { x, y },
  );
const centre = async (page: Page, name: string) => {
  const b = (await item(page, name).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

/** Moves the first line's train between A and B, to (850, 400), and returns its id. */
async function trainBetween(page: Page) {
  const { lines, trains } = await live(page);
  const id = trains.find((t) => t.line === lines[0]!.id)!.id;
  await page.evaluate((id) => {
    (window.__hw!.world!() as unknown as Live).trains.find((x) => x.id === id)!.dist = 50;
  }, id);
  await page.evaluate(() => new Promise(requestAnimationFrame));
  return id;
}

/** A touch drag from `from` to `to`; with `hold`, a long press first, which must pick the item up. */
const swipeOn =
  (page: Page) =>
  (from: Pt, to: Pt, hold = 0) =>
    swipe(
      page,
      [from, to],
      hold,
      hold ? () => expect(page.locator('[data-ghost]')).toBeVisible() : undefined,
    );

/** Press at `from`, move to `to` in 12 steps, then `release` (or leave it held, to look mid-drag). */
async function mouseDrag(page: Page, from: Pt, to: Pt, release = true) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  if (release) await page.mouse.up();
}

test('a locomotive dragged onto a line runs a second train there', async ({ page }) => {
  await ready(page);
  const before = await live(page);
  await mouseDrag(page, await centre(page, 'Locomotives'), await onPage(page, [860, 400]));
  const after = await live(page);
  expect(after.trains).toHaveLength(before.trains.length + 1);
  expect(after.trains.filter((t) => t.line === before.lines[0]!.id)).toHaveLength(2);
  expect(after.inv.locos).toBe(before.inv.locos - 1);
  await expect(page.locator('[data-ghost]')).toBeHidden();
});

test('a carriage dragged onto a train gives it 12 seats', async ({ page }) => {
  await ready(page);
  const target = await onPage(page, PLACES.A); // its train stands at A
  await mouseDrag(page, await centre(page, 'Carriages'), target, false);
  await expect(page.locator('[data-ghost]')).toBeVisible();
  expect(await dropView(page)).toMatchObject({ ok: true });
  await page.mouse.up();
  const w = await live(page);
  const train = w.trains.find((t) => t.line === w.lines[0]!.id)!;
  expect(train.cars).toBe(1); // 6 seats in the locomotive and 6 in the carriage
});

test('an interchange goes onto a station; a second one there is refused with the reason', async ({
  page,
}) => {
  const ids = await ready(page);
  const e = await onPage(page, PLACES.E);
  await mouseDrag(page, await centre(page, 'Interchanges'), e);
  let w = await live(page);
  expect(w.stations.find((s) => s.id === ids.E)!.interchange).toBe(true);
  const left = w.inv.interchanges;

  await mouseDrag(page, await centre(page, 'Interchanges'), e, false);
  expect(await dropView(page)).toMatchObject({ ok: false });
  await expect(page.getByText('Already an interchange', { exact: true }).first()).toBeVisible();
  await page.mouse.up();
  w = await live(page);
  expect(w.inv.interchanges).toBe(left);
});

test('let go anywhere but the map and nothing happens', async ({ page }) => {
  await ready(page);
  const before = await live(page);
  const menu = (await page.getByRole('button', { name: 'Menu', exact: true }).boundingBox())!;
  await mouseDrag(page, await centre(page, 'Locomotives'), { x: menu.x + 4, y: menu.y + 4 });
  expect((await live(page)).trains).toHaveLength(before.trains.length);
  expect(await dropView(page)).toBeNull();
  await expect(page.locator('[data-ghost]')).toBeHidden();
  // Out over the map and back onto the item itself: still nothing, and the release doesn't open its popover
  const loco = await centre(page, 'Locomotives');
  await mouseDrag(page, loco, await onPage(page, [860, 400]), false);
  await page.mouse.move(loco.x, loco.y, { steps: 12 });
  await page.mouse.up();
  expect((await live(page)).trains).toHaveLength(before.trains.length);
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(page.locator(':popover-open')).toHaveCount(0);
});

test('a running train dragged onto another line moves there at its next stop', async ({ page }) => {
  await ready(page);
  const { lines } = await live(page);
  const train = { id: await trainBetween(page) };
  // Onto its own line first: refused, and it says why
  await mouseDrag(page, await onPage(page, [850, 400]), await onPage(page, [880, 400]));
  await expect(page.getByText('Already runs on this line', { exact: true }).first()).toBeVisible();
  expect((await live(page)).trains.find((t) => t.id === train.id)!.pending).toBeUndefined();
  await mouseDrag(page, await onPage(page, [850, 400]), await onPage(page, [1040, 400]));
  expect((await live(page)).trains.find((t) => t.id === train.id)!.pending).toEqual({
    kind: 'move',
    line: lines[1]!.id,
    near: expect.any(Number),
  });
});

test('by touch: a long press picks things up, and a train drags to another line', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'touch drags go through CDP on the phone');
  const ids = await ready(page);
  const before = await live(page);
  const slide = swipeOn(page);
  const line2 = await onPage(page, [1060, 400]);

  // A quick drag is not a pick-up; held still for a moment, it is
  await slide(await centre(page, 'Locomotives'), line2);
  expect((await live(page)).trains).toHaveLength(before.trains.length);
  await slide(await centre(page, 'Locomotives'), line2, 400);
  let w = await live(page);
  expect(w.trains.filter((t) => t.line === before.lines[1]!.id)).toHaveLength(2);

  await slide(await centre(page, 'Carriages'), await onPage(page, PLACES.A), 400);
  await slide(await centre(page, 'Interchanges'), await onPage(page, PLACES.E), 400);
  w = await live(page);
  const train = w.trains.find((t) => t.line === before.lines[0]!.id)!;
  expect(train.cars).toBe(1);
  expect(w.stations.find((s) => s.id === ids.E)!.interchange).toBe(true);

  await trainBetween(page);
  await slide(await onPage(page, [850, 400]), line2);
  expect((await live(page)).trains.find((t) => t.id === train.id)!.pending).toMatchObject({
    kind: 'move',
    line: before.lines[1]!.id,
  });
});

const popover = (page: Page) => page.getByRole('dialog', { name: /^Train on Line 1/ });
const trainOf = async (page: Page, id: number) => (await live(page)).trains.find((t) => t.id === id);
/** Runs the paused game for 20 s of game time: long enough to reach the next stop and dwell there. */
const runOn = (page: Page) => page.evaluate(() => window.__hw!.stepTicks!(600));

test('a tap on a train opens its popover: a carriage goes on and comes off', async ({ page }) => {
  await ready(page);
  const id = await trainBetween(page);
  await page.evaluate(() => void ((window.__hw!.world!() as unknown as Live).inv.cars = 1));
  const at = await onPage(page, [850, 400]);
  await page.mouse.click(at.x, at.y);
  const pop = popover(page);
  await expect(pop).toContainText('0 on board, 6 seats');
  await scan(page, 'train popover');

  await pop.getByRole('button', { name: 'Add a carriage' }).click();
  await expect(pop).toContainText('0 on board, 12 seats');
  expect((await trainOf(page, id))!.cars).toBe(1);
  await expect(pop.getByRole('button', { name: 'Add a carriage' })).toBeDisabled(); // that was the last one

  await pop.getByRole('button', { name: 'Take a carriage off' }).click();
  await expect(pop).toContainText('0 on board, 6 seats');
  const w = await live(page);
  expect(w.trains.find((t) => t.id === id)!.cars).toBe(0);
  expect(w.inv.cars).toBe(1);
  await expect(pop.getByRole('button', { name: 'Take a carriage off' })).toBeDisabled();

  // Esc closes it, even with focus outside it, and does nothing else
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('Escape');
  await expect(pop).toBeHidden();
  await expect(page.getByRole('dialog', { name: 'Paused' })).toBeHidden();
});

test('a train too full to lose a carriage says so', async ({ page }) => {
  await ready(page);
  const id = await trainBetween(page);
  await page.evaluate((id) => {
    const hw = window.__hw!;
    hw.queue!({ t: 'car.add', train: id });
    const w = hw.world!() as unknown as Live;
    const t = w.trains.find((x) => x.id === id)!;
    for (let i = 0; i < 7; i++)
      t.riders.push({ id: w.nextId++, dest: w.stations[1]!.symbol, origin: w.stations[0]!.id, bornTick: 0 });
  }, id);
  const at = await onPage(page, [850, 400]);
  await page.mouse.click(at.x, at.y);
  const pop = popover(page);
  await expect(pop).toContainText('7 on board, 12 seats');
  await pop.getByRole('button', { name: 'Take a carriage off' }).click();
  await expect(pop.getByRole('status')).toHaveText('Train is too full to detach a carriage');
  expect((await trainOf(page, id))!.cars).toBe(1);
});

test('the popover moves a train to another line at its next stop, and makes it a bullet', async ({
  page,
}) => {
  const { C } = await ready(page);
  const id = await trainBetween(page);
  const { lines, inv } = await live(page);
  const at = await onPage(page, [850, 400]);
  await page.mouse.click(at.x, at.y);
  const pop = page.locator('[data-train-popover]'); // its name changes with the train
  await pop.getByRole('button', { name: /^Move to Line 2,/ }).click();
  await expect(pop.getByRole('status')).toHaveText('Changes to Line 2 at its next stop');
  expect((await trainOf(page, id))!.pending).toEqual({ kind: 'move', line: lines[1]!.id, near: C });

  await pop.getByRole('radio', { name: 'Bullet' }).check({ force: true });
  await expect(pop).toHaveAccessibleName(/^Bullet train on Line 1/);
  await expect(pop.getByRole('button', { name: 'Add a carriage' })).toHaveCount(0);
  const t = (await trainOf(page, id))!;
  expect([t.kind, t.cars]).toEqual(['bullet', 0]);
  expect((await live(page)).inv.cars).toBe(inv.cars - 1);

  await runOn(page);
  const moved = (await trainOf(page, id))!;
  expect([moved.line, moved.kind, moved.pending]).toEqual([lines[1]!.id, 'bullet', undefined]);
  await expect(pop).toHaveAccessibleName(/^Bullet train on Line 2/);
  await expect(pop.getByRole('button', { name: /^Move to Line 1,/ })).toBeVisible();
});

test('Back to depot sends the train home at its next stop', async ({ page }) => {
  await ready(page);
  const before = await live(page);
  const id = await trainBetween(page);
  const at = await onPage(page, [850, 400]);
  await page.mouse.click(at.x, at.y);
  await popover(page).getByRole('button', { name: 'Back to depot' }).click();
  await expect(popover(page)).toBeHidden();
  expect((await trainOf(page, id))!.pending).toEqual({ kind: 'remove' });
  await runOn(page);
  expect(await trainOf(page, id)).toBeUndefined();
  expect((await live(page)).inv.locos).toBe(before.inv.locos + 1);
});

test('a train dropped on the dock goes back to the depot', async ({ page }) => {
  await ready(page);
  const before = await live(page);
  const id = await trainBetween(page);
  const dock = page.locator('[data-dock]');
  await mouseDrag(page, await onPage(page, [850, 400]), await centre(page, 'Carriages'), false);
  await expect(dock).toHaveAttribute('data-over', '');
  expect(await dropView(page)).toBeNull(); // no halo on the map
  await page.mouse.up();
  await expect(dock).not.toHaveAttribute('data-over');
  expect((await trainOf(page, id))!.pending).toEqual({ kind: 'remove' });
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(page.locator(':popover-open')).toHaveCount(0); // the release opened nothing in the dock
  await runOn(page);
  expect(await trainOf(page, id)).toBeUndefined();
  expect((await live(page)).inv.locos).toBe(before.inv.locos + 1);
});

test('by touch: a tap opens the train popover, and a train drags onto the dock', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'touch drags go through CDP on the phone');
  await ready(page);
  const id = await trainBetween(page);
  const at = await onPage(page, [850, 400]);
  await page.touchscreen.tap(at.x, at.y);
  const pop = popover(page);
  await pop.getByRole('button', { name: 'Add a carriage' }).tap();
  await expect(pop).toContainText('12 seats');
  await pop.getByRole('button', { name: 'Take a carriage off' }).tap();
  await expect(pop).toContainText('6 seats');
  expect((await trainOf(page, id))!.cars).toBe(0);

  await page.keyboard.press('Escape');
  await expect(pop).toBeHidden();
  const slide = swipeOn(page);
  await slide(at, await centre(page, 'Carriages'));
  expect((await trainOf(page, id))!.pending).toEqual({ kind: 'remove' });
});
