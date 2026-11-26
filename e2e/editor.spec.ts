// The City Creator (CITY-001 to CITY-006, MODE-004): it opens from the menu on a copy of Verrow and shows the map,
// every edit undoes and redoes, the tools pick and pan, stations are placed, moved and deleted, water is drawn and
// reshaped, the scenario is set, the map is checked and playtested, maps are saved to the library, played as custom
// games and come back after a crash, and leaving with changes asks first.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { World } from '../src/sim/types';
import { drag, expect, openMenu, scan, swipe, test } from './fixtures';

type Pt = { x: number; y: number };
// In Verrow's river, where it bends west of the centre, and dry land well east of it
const RIVER = { x: 607, y: 415 };
const LAND = { x: 1250, y: 500 };
const xy = (p: Pt) => [p.x, p.y] as const;

const draft = (page: Page) => page.evaluate(() => window.__hw!.editor!.draft());
const picked = (page: Page) => page.evaluate(() => window.__hw!.editor!.selection());
const camera = (page: Page) =>
  page.evaluate(() => {
    const { x, y, zoom } = window.__hw!.camera!;
    return { x, y, zoom };
  });

/** A world point on the page. */
const onPage = (page: Page, p: Pt) =>
  page.evaluate((p) => {
    const box = document.querySelector('canvas')!.getBoundingClientRect();
    const s = window.__hw!.camera!.worldToScreen(p, { x: 0, y: 0 });
    return { x: s.x + box.left, y: s.y + box.top };
  }, p);

/** The colour drawn at a world point. */
const colourAt = (page: Page, p: Pt) =>
  page.evaluate((p) => {
    const c = document.querySelector('canvas')!;
    const k = c.width / c.getBoundingClientRect().width;
    const s = window.__hw!.camera!.worldToScreen(p, { x: 0, y: 0 });
    return [...c.getContext('2d')!.getImageData(Math.round(s.x * k), Math.round(s.y * k), 1, 1).data];
  }, p);

const frames = (page: Page, n = 3) =>
  page.evaluate(async (n) => {
    for (let i = 0; i < n; i++) await new Promise(requestAnimationFrame);
  }, n);

async function openCopy(page: Page) {
  await openMenu(page);
  await page.getByRole('button', { name: 'Map editor' }).click();
  await page.getByRole('button', { name: 'Copy Verrow' }).click();
  await page.waitForFunction(() => window.__hw?.editor);
  await frames(page);
}

test('the editor opens from the menu in under a second, on a copy of Verrow with its map', async ({
  page,
}) => {
  await openMenu(page);
  // Timed in the page, from each click to what it opens: the start (the editor's chunk loads here) and the map's
  // first frame. Not Playwright's own waits before it clicks.
  await page.evaluate(() => {
    const at: number[] = [];
    (window as unknown as { clicks: number[] }).clicks = at;
    addEventListener('click', () => at.push(performance.now()), true);
  });
  const clicks = () => page.evaluate(() => (window as unknown as { clicks: number[] }).clicks);
  await page.getByRole('button', { name: 'Map editor' }).click();
  await page.getByRole('button', { name: 'Copy Verrow' }).waitFor();
  const shown = await page.evaluate(() => performance.now());
  await page.getByRole('button', { name: 'Copy Verrow' }).click();
  await page.waitForFunction(() => window.__hw?.editor);
  const drawn = await page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    return performance.now();
  });
  const [a, b] = await clicks();
  const took = shown - a! + (drawn - b!);
  console.log(`editor open: ${Math.round(took)} ms`);
  expect(took).toBeLessThan(1000);

  const d = await draft(page);
  expect(d.name).toBe('Copy of Verrow');
  expect(d.water).toHaveLength(1);
  await expect(page.getByRole('textbox', { name: 'Map name' })).toHaveValue('Copy of Verrow');
  await expect(page.getByRole('img', { name: 'Map of Copy of Verrow' })).toBeVisible();
  // The river is drawn where the draft has it
  expect(await colourAt(page, RIVER)).not.toEqual(await colourAt(page, LAND));
  await scan(page, 'map editor');
});

test('an empty map has no water, and the inspector says so', async ({ page }) => {
  await openMenu(page);
  await page.getByRole('button', { name: 'Map editor' }).click();
  await scan(page, 'map editor start');
  await page.getByRole('button', { name: 'Empty map' }).click();
  await page.waitForFunction(() => window.__hw?.editor);
  expect((await draft(page)).water).toEqual([]);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  await expect(inspector).toContainText('Water');
  await expect(inspector).toContainText('None');
});

test('every edit undoes and redoes, by keys and by the buttons', async ({ page }) => {
  await openCopy(page);
  const name = page.getByRole('textbox', { name: 'Map name' });
  const undo = page.getByRole('button', { name: 'Undo' });
  const redo = page.getByRole('button', { name: 'Redo' });
  await expect(undo).toBeDisabled();

  // Rename: one step, taken when the field is left
  await name.fill('Lowmarsh');
  await name.press('Enter');
  expect((await draft(page)).name).toBe('Lowmarsh');

  // Pick the river and delete it
  const river = await onPage(page, RIVER);
  await page.mouse.click(river.x, river.y);
  expect(await picked(page)).toEqual({ kind: 'water', index: 0 });
  await expect(page.getByRole('region', { name: 'Inspector' })).toContainText('Corners');
  await page.keyboard.press('Delete');
  expect((await draft(page)).water).toEqual([]);
  expect(await picked(page)).toBeNull();

  await page.keyboard.press('ControlOrMeta+z');
  expect((await draft(page)).water).toHaveLength(1);
  await undo.click();
  await expect(name).toHaveValue('Copy of Verrow');
  await expect(undo).toBeDisabled();
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(name).toHaveValue('Lowmarsh');
  await redo.click();
  expect((await draft(page)).water).toEqual([]);
  await expect(redo).toBeDisabled();
});

test('Select picks and clears; Pan only moves the map', async ({ page }) => {
  await openCopy(page);
  const river = await onPage(page, RIVER);
  const land = await onPage(page, LAND);
  await page.mouse.click(river.x, river.y);
  expect(await picked(page)).toEqual({ kind: 'water', index: 0 });
  await page.mouse.click(land.x, land.y);
  expect(await picked(page)).toBeNull();
  await page.mouse.click(river.x, river.y);
  await page.keyboard.press('Escape');
  expect(await picked(page)).toBeNull();

  // A drag with Pan moves the map, and a tap with it picks nothing. Zoomed in first, so it can move both ways.
  await page.evaluate((p) => {
    const c = window.__hw!.camera!;
    c.centreOn(p);
    c.zoomAt(c.w / 2, c.h / 2, 2);
  }, RIVER);
  await page.getByRole('button', { name: 'Pan' }).click();
  await expect(page.getByRole('button', { name: 'Pan' })).toHaveAttribute('aria-pressed', 'true');
  const before = await camera(page);
  const from = await onPage(page, RIVER);
  await drag(page, [from, { x: from.x + 60, y: from.y + 30 }]);
  expect(await camera(page)).not.toEqual(before); // 1:1, as in the game (input.spec), short of the city's edge
  const river2 = await onPage(page, RIVER);
  await page.mouse.click(river2.x, river2.y);
  expect(await picked(page)).toBeNull();
});

test('stations: place three, move one, delete one, and the draft keeps two', async ({ page }) => {
  await openMenu(page);
  await page.getByRole('button', { name: 'Map editor' }).click();
  await page.getByRole('button', { name: 'Empty map' }).click();
  await page.waitForFunction(() => window.__hw?.editor);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const stations = async () => (await draft(page)).stations ?? [];
  const tap = async (p: Pt) => {
    const at = await onPage(page, p);
    await page.mouse.click(at.x, at.y);
  };

  await page.getByRole('button', { name: 'Station' }).click();
  await expect(inspector).toContainText('New station');
  await inspector.getByRole('radio', { name: 'Office' }).check({ force: true });
  await tap({ x: 400, y: 500 });
  await tap({ x: 800, y: 500 });
  await page.keyboard.down('Shift'); // on the grid
  await tap({ x: 1203, y: 497 });
  await page.keyboard.up('Shift');
  expect((await stations()).map((s) => s.pos)).toEqual([
    { x: 400, y: 500 },
    { x: 800, y: 500 },
    { x: 1200, y: 500 },
  ]);
  expect((await stations())[0]!.symbol).toBe('off');
  // A tap on a station picks it rather than placing another
  await tap({ x: 800, y: 500 });
  expect(await picked(page)).toEqual({ kind: 'stations', ids: [1] });
  expect(await stations()).toHaveLength(3);
  await expect(inspector).toContainText('Office station');
  await expect(inspector.getByRole('group', { name: 'Order' })).toContainText('2 of 3');
  await expect(inspector.getByRole('button', { name: 'A week later' })).toBeDisabled(); // one of the first three

  // Move one with Select, as far as the edge: it stays on the map, and is marked
  await page.getByRole('button', { name: 'Select' }).click();
  await drag(page, [await onPage(page, { x: 800, y: 500 }), await onPage(page, { x: 800, y: 990 })]);
  const moved = (await stations())[1]!.pos;
  expect(moved.x).toBe(800);
  expect(moved.y).toBeGreaterThan(960);
  await expect(inspector).toContainText('Too near the edge of the map');
  await page.keyboard.press('ControlOrMeta+z');
  expect((await stations())[1]!.pos).toEqual({ x: 800, y: 500 });
  await drag(page, [await onPage(page, { x: 800, y: 500 }), await onPage(page, { x: 800, y: 700 })]);
  expect((await stations())[1]!.pos.y).toBeGreaterThan(650);

  // A marquee picks the stations inside it, and the inspector deletes them
  await drag(page, [await onPage(page, { x: 300, y: 400 }), await onPage(page, { x: 900, y: 800 })]);
  expect(await picked(page)).toEqual({ kind: 'stations', ids: [0, 1] });
  await expect(inspector).toContainText('2 stations');
  await page.mouse.click(...xy(await onPage(page, { x: 1600 / 2, y: 100 })));
  expect(await picked(page)).toBeNull();
  await tap({ x: 1200, y: 500 });
  await inspector.getByRole('button', { name: 'Delete' }).click();
  expect((await stations()).map((s) => s.pos)).toEqual([
    { x: 400, y: 500 },
    { x: 800, y: (await stations())[1]!.pos.y },
  ]);
  await scan(page, 'map editor stations');
});

test('water: draw a five-corner lake, add a corner by its midpoint, take one away, and brush a river', async ({
  page,
}, info) => {
  await openMenu(page);
  await page.getByRole('button', { name: 'Map editor' }).click();
  await page.getByRole('button', { name: 'Empty map' }).click();
  await page.waitForFunction(() => window.__hw?.editor);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const water = async () => (await draft(page)).water;
  const tap = async (p: Pt) => page.mouse.click(...xy(await onPage(page, p)));
  const lake = [
    { x: 400, y: 300 },
    { x: 700, y: 250 },
    { x: 850, y: 450 },
    { x: 650, y: 650 },
    { x: 380, y: 550 },
  ];

  await page.getByRole('button', { name: 'Water' }).click();
  await expect(inspector).toContainText('New water');
  for (const p of lake) await tap(p);
  await tap({ x: 1000, y: 500 }); // its edge would cross the shape: not taken
  expect(await water()).toEqual([]);
  await tap(lake[0]!); // the first corner again closes it
  expect(await water()).toEqual([lake]);
  expect(await picked(page)).toEqual({ kind: 'water', index: 0 });

  // A drag from halfway along the first edge adds a corner there
  await drag(page, [await onPage(page, { x: 550, y: 275 }), await onPage(page, { x: 550, y: 180 })]);
  expect((await water())[0]).toHaveLength(6);
  expect((await water())[0]![1]).toEqual({ x: 550, y: 180 });
  await page.keyboard.press('ControlOrMeta+z');
  expect(await water()).toEqual([lake]);
  await page.keyboard.press('ControlOrMeta+Shift+z');

  // …and Alt-click takes it away again, or a long press on a touch screen
  const corner = await onPage(page, { x: 550, y: 180 });
  if (info.project.name === 'chrome-phone') await swipe(page, [corner], 450);
  else {
    await page.keyboard.down('Alt');
    await page.mouse.click(corner.x, corner.y);
    await page.keyboard.up('Alt');
  }
  expect(await water()).toEqual([lake]);

  // While drawing, undo takes back the last corner and Esc drops the shape
  await tap({ x: 1100, y: 200 });
  await tap({ x: 1300, y: 200 });
  await page.keyboard.press('ControlOrMeta+z');
  await tap({ x: 1300, y: 400 });
  await tap({ x: 1100, y: 400 });
  await page.keyboard.press('Escape');
  await tap({ x: 1100, y: 400 });
  expect(await water()).toEqual([lake]); // nothing closed, and the lake is still there

  // A river brushed in from the top edge
  await page.keyboard.press('Escape');
  await inspector.getByRole('radio', { name: 'River' }).check({ force: true });
  await drag(page, [
    await onPage(page, { x: 1200, y: -15 }),
    await onPage(page, { x: 1250, y: 350 }),
    await onPage(page, { x: 1300, y: 700 }),
  ]);
  const rivers = await water();
  expect(rivers).toHaveLength(2);
  expect(rivers[1]!.filter((p) => p.y === 0)).toHaveLength(2);
  expect(await picked(page)).toEqual({ kind: 'water', index: 1 });
  await scan(page, 'map editor water');
});

test('the scenario tab: a line limit of 2 makes it into the draft, presets fill in, tides switch off', async ({
  page,
}) => {
  await openCopy(page);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  await inspector.getByRole('radio', { name: 'Scenario' }).check({ force: true });
  await expect(inspector.getByRole('radio', { name: 'Normal' })).toBeChecked(); // Verrow's own values
  await scan(page, 'map editor scenario');

  const fewer = inspector.getByRole('button', { name: 'Fewer lines' });
  for (let i = 0; i < 4; i++) await fewer.click(); // 6 → 2
  let d = await draft(page);
  expect(d.maxLines).toBe(2);
  expect(d.start.lines).toBe(2); // the starting lines come down with the limit
  await expect(inspector.getByRole('radio', { name: 'Custom' })).toBeChecked();

  await inspector.getByRole('radio', { name: 'Hard' }).check({ force: true });
  d = await draft(page);
  expect([d.difficulty, d.maxLines, d.start.lines]).toEqual([1.25, 5, 2]);

  await inspector.getByRole('switch', { name: 'Living City' }).click();
  expect((await draft(page)).tideStrength).toBe(0);
  await expect(inspector.getByRole('slider', { name: 'Strength' })).toHaveCount(0);

  await inspector.getByRole('radio', { name: 'Violet' }).check({ force: true });
  expect((await draft(page)).accent).toBe('highmere');

  // Each change is one step back
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Undo' }).click();
  d = await draft(page);
  expect([d.maxLines, d.accent, d.tideStrength]).toEqual([2, 'verrow', undefined]);
});

test('the check names a station in the river and picks it; a playtest plays the draft and comes back to it', async ({
  page,
}) => {
  await openCopy(page);
  const validate = page.getByRole('button', { name: /^Validate/ });
  const playtest = page.getByRole('button', { name: 'Playtest' });
  await expect(playtest).toBeEnabled(); // a copy of Verrow passes as it is
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await expect(save).toBeEnabled();

  // A station in the river: one thing to fix, and nothing can be played
  await page.getByRole('button', { name: 'Station' }).click();
  const river = await onPage(page, RIVER);
  await page.mouse.click(river.x, river.y);
  await expect(validate).toHaveAccessibleName(/^Validate\s*1\s*to fix$/);
  await expect(playtest).toBeDisabled();
  await expect(save).toBeDisabled(); // no unplayable map is saved
  await page.getByRole('button', { name: 'Select' }).click();
  await page.keyboard.press('Escape'); // nothing picked
  await validate.click();
  const check = page.getByRole('dialog', { name: 'Map check' });
  await check.getByRole('button', { name: 'Station 1 must not be in water.' }).click();
  expect(await picked(page)).toEqual({ kind: 'stations', ids: [0] });
  await expect(check).toBeHidden();
  await expect(page.getByRole('region', { name: 'Inspector' })).toContainText('In the water');

  // Taken back, and the line limit lowered: the map passes, and that's the draft the game plays
  await page.getByRole('button', { name: 'Undo' }).click();
  const inspector = page.getByRole('region', { name: 'Inspector' });
  await inspector.getByRole('radio', { name: 'Scenario' }).check({ force: true });
  await inspector.getByRole('button', { name: 'Fewer lines' }).click();
  await expect(playtest).toBeEnabled();
  const before = await draft(page);
  await playtest.click();
  await page.waitForFunction(() => (window.__hw?.world?.() as World | undefined)?.stations.length === 3);
  const city = await page.evaluate(() => (window.__hw!.world!() as World).city);
  expect([city.name, city.maxLines]).toEqual(['Copy of Verrow', 5]);

  // Back by the pause menu: the same draft, with its undo
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Back to editor' }).click();
  await page.waitForFunction(() => window.__hw?.editor);
  expect(await draft(page)).toEqual(before);
  await page.getByRole('button', { name: 'Undo' }).click();
  expect((await draft(page)).maxLines).toBe(6);
  // Undone to where it opened, it leaves without asking; and nothing of the playtest was kept to continue
  await page.getByRole('button', { name: 'Back' }).first().click();
  await expect(page.getByRole('button', { name: 'Map editor' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Continue/ })).toHaveCount(0);
});

test('the library: save, reload, open, duplicate and delete', async ({ page }) => {
  await openMenu(page);
  await page.getByRole('button', { name: 'Map editor' }).click();
  await page.getByRole('button', { name: 'Empty map' }).waitFor();
  const library = page.getByRole('list', { name: 'Your maps' });
  await expect(library).toHaveCount(0); // none yet
  await page.getByRole('button', { name: 'Empty map' }).click();
  await page.waitForFunction(() => window.__hw?.editor);
  const name = page.getByRole('textbox', { name: 'Map name' });
  await name.fill('Saltmarsh');
  await name.press('Enter');
  await page.getByRole('button', { name: 'Save', exact: true }).click(); // once the check has passed
  await expect(page.getByRole('button', { name: 'Saved' })).toBeDisabled();
  const id = (await draft(page)).id;

  await page.reload(); // saved, so nothing asks
  await expect(library.getByRole('listitem')).toHaveCount(1);
  await expect(library.locator('img')).toHaveAttribute('src', /^data:image\/webp;base64,/);
  await scan(page, 'map library');
  await page.getByRole('button', { name: 'Open Saltmarsh' }).click();
  await page.waitForFunction(() => window.__hw?.editor);
  expect(await draft(page)).toMatchObject({ id, name: 'Saltmarsh' });
  await expect(page.getByRole('button', { name: 'Saved' })).toBeDisabled();

  await page.getByRole('button', { name: 'Back' }).first().click();
  await page.getByRole('button', { name: 'Map editor' }).click();
  await page.getByRole('button', { name: 'Duplicate Saltmarsh' }).click();
  await expect(library.getByRole('heading')).toHaveText(['Copy of Saltmarsh', 'Saltmarsh']); // newest first
  await page.getByRole('button', { name: 'Delete Copy of Saltmarsh' }).click();
  const ask = page.getByRole('dialog', { name: 'Delete Copy of Saltmarsh?' });
  await ask.getByRole('button', { name: 'Delete' }).click();
  await expect(library.getByRole('heading')).toHaveText(['Saltmarsh']);
});

test('a saved map plays as a custom game: continued after a reload, recorded, kept as a replay (MODE-004)', async ({
  page,
}) => {
  await openCopy(page);
  const name = page.getByRole('textbox', { name: 'Map name' });
  await name.fill('Saltmarsh');
  await name.press('Enter');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Saved' })).toBeDisabled();
  const id = (await draft(page)).id;
  await page.getByRole('button', { name: 'Back' }).first().click();
  await page.getByRole('button', { name: 'Map editor' }).click();
  await page.getByRole('button', { name: 'Play Saltmarsh' }).click();
  await page.waitForFunction(() => (window.__hw?.world?.() as World | undefined)?.stations.length === 3);
  const world = () => page.evaluate(() => window.__hw!.world!() as World);
  expect(await world()).toMatchObject({ cityId: id, city: { name: 'Saltmarsh' } });

  await page.evaluate(() => window.__hw!.stepTicks!(120));
  await page.reload(); // the run goes on, on its own map
  await page.waitForFunction(() => ((window.__hw?.world?.() as World | undefined)?.tick ?? 0) >= 120);
  expect(await world()).toMatchObject({ cityId: id, city: { name: 'Saltmarsh' } });
  await page.evaluate(() => {
    const hw = window.__hw!;
    const w = () => hw.world!() as World;
    hw.queue!({
      t: 'line.create',
      stops: w()
        .stations.slice(0, 3)
        .map((s) => s.id),
    });
    for (let i = 0; i < 400 && w().status !== 'over'; i++) {
      if (w().status === 'awaitingUpgrade') hw.queue!({ t: 'upgrade.choose', pick: 0 });
      hw.stepTicks!(150);
    }
  });
  const score = (await world()).stats.delivered;
  const over = page.getByRole('dialog', { name: /couldn't cope\.$/ });
  await expect(over.getByRole('button', { name: 'Watch replay' })).toBeVisible();
  await expect(over.getByRole('button', { name: 'Share' })).toBeVisible(); // the map's own link (CITY-008)
  await over.getByRole('button', { name: 'Menu' }).click();

  await page.getByRole('button', { name: 'Stats' }).click();
  const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Custom maps' }) });
  await expect(card.getByRole('definition')).toHaveText(score.toLocaleString('en-US'));
  await expect(card.getByRole('term')).toHaveText('Saltmarsh');
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Replays' }).click();
  await expect(page.getByRole('list', { name: 'Replays' }).getByRole('heading')).toHaveText(['Saltmarsh']);
  await page.getByRole('button', { name: /^Watch Saltmarsh/ }).click(); // it plays from the map it carries
  await page.waitForFunction(() => (window.__hw?.world?.() as World | undefined)?.city.name === 'Saltmarsh');
});

test('a map exports to a file and imports back the same; a bad file is refused with its reason (CITY-007)', async ({
  page,
}) => {
  await openCopy(page);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Saved' })).toBeDisabled();
  const saved = await draft(page);
  await page.getByRole('button', { name: 'Back' }).first().click();
  await page.getByRole('button', { name: 'Map editor' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export Copy of Verrow' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('Copy of Verrow.headway-city.json');
  const file = await download.path();
  await page.getByRole('button', { name: 'Delete Copy of Verrow' }).click();
  await page
    .getByRole('dialog', { name: 'Delete Copy of Verrow?' })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(page.getByRole('list', { name: 'Your maps' })).toHaveCount(0);

  const input = page.getByLabel('Map file to import');
  await input.setInputFiles(file);
  await expect(page.getByRole('status')).toHaveText('Added Copy of Verrow');
  await page.getByRole('button', { name: 'Open Copy of Verrow' }).click();
  await page.waitForFunction(() => window.__hw?.editor);
  expect(await draft(page)).toEqual(saved);

  await page.getByRole('button', { name: 'Back' }).first().click();
  await page.getByRole('button', { name: 'Map editor' }).click();
  await input.setInputFiles({
    name: 'notes.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"v":1'),
  });
  const refused = page.getByRole('dialog', { name: "Can't add notes.json" });
  await expect(refused).toContainText("It isn't a map file.");
  await scan(page, 'refused map file');
  await refused.getByRole('button', { name: 'OK' }).click();
  await expect(page.getByRole('list', { name: 'Your maps' }).getByRole('listitem')).toHaveCount(1);

  // Dropped on the screen, the same file again is a second map: the first has its id
  await page.evaluate(
    (text) => {
      const dt = new DataTransfer();
      dt.items.add(new File([text], 'again.headway-city.json', { type: 'application/json' }));
      document.body.dispatchEvent(
        new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }),
      );
    },
    readFileSync(file, 'utf8'),
  );
  await expect(page.getByRole('list', { name: 'Your maps' }).getByRole('listitem')).toHaveCount(2);
  const ids = await page.evaluate(async () =>
    (await window.__hw!.idb.list('maps')).map((e) => (e.value as { config: { id: string } }).config.id),
  );
  expect(new Set(ids).size).toBe(2);
});

test('a map with unsaved changes comes back after a forced reload', async ({ page }) => {
  await openCopy(page);
  const name = page.getByRole('textbox', { name: 'Map name' });
  await name.fill('Riverside');
  await name.press('Enter');
  await page.getByRole('button', { name: 'Station' }).click();
  const at = await onPage(page, LAND);
  await page.mouse.click(at.x, at.y);
  const before = await draft(page);

  page.on('dialog', (d) => void d.accept()); // the browser's own "Leave site?"
  await page.reload();
  const lost = page.getByRole('region', { name: 'Unsaved changes to Riverside' });
  await expect(lost).toBeVisible();
  await scan(page, 'map editor recovery');
  await lost.getByRole('button', { name: 'Recover' }).click();
  await page.waitForFunction(() => window.__hw?.editor);
  expect(await draft(page)).toEqual(before);
  // Still unsaved: leaving asks, and once left, there's nothing to recover
  await page.getByRole('button', { name: 'Back' }).first().click();
  await page.getByRole('dialog', { name: 'Leave this map?' }).getByRole('button', { name: 'Leave' }).click();
  await page.getByRole('button', { name: 'Map editor' }).click();
  await page.getByRole('button', { name: 'Empty map' }).waitFor();
  await expect(page.getByRole('region', { name: /^Unsaved changes/ })).toHaveCount(0);
});

test('leaving with changes asks first, by Back and by the browser', async ({ page }) => {
  await openCopy(page);
  // No changes: Back just goes, to the menu
  const editor = page.getByRole('button', { name: 'Map editor' });
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(editor).toBeVisible();
  await editor.click();
  await page.getByRole('button', { name: 'Copy Verrow' }).click();
  await page.waitForFunction(() => window.__hw?.editor);

  const name = page.getByRole('textbox', { name: 'Map name' });
  await name.fill('Lowmarsh');
  await name.press('Enter');
  const ask = page.getByRole('dialog', { name: 'Leave this map?' });
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Keep editing' }).click();
  await expect(ask).toBeHidden();
  expect((await draft(page)).name).toBe('Lowmarsh');

  await page.goBack();
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Leave' }).click();
  await expect(editor).toBeVisible();
  // …and the way back in starts afresh
  await editor.click();
  await page.getByRole('button', { name: 'Copy Verrow' }).click();
  await page.waitForFunction(() => window.__hw?.editor);
  expect((await draft(page)).name).toBe('Copy of Verrow');
});
