// The game-over screen (UI-015): forced through the hook on a fixed seed. Every stat shows and matches the world,
// the map is framed beside the panel, Esc can't close it, and Play again and Menu work. The sequence ends within
// 2.5 s, and at once under reduced motion (the config's default).
import type { Page } from '@playwright/test';
import { stationName } from '../src/sim/names';
import { expect, openGame, test } from './fixtures';

type S = { id: number; pos: { x: number; y: number }; symbol: 'res' };
type Over = { score: number; ticks: number; cause: number; busiest: number[]; topLines: { line: number }[] };
type W = { seed: number; tick: number; status: string; stations: S[]; lines: { id: number }[]; over: Over };

/** One line through the opening stations, then run until the stations off it overcrowd. Returns `performance.now()`
 *  in the page at the moment the run ended, and the world. */
async function endRun(page: Page) {
  await page.addInitScript(() => history.replaceState(history.state, '', '/?seed=7'));
  await openGame(page);
  return page.evaluate(() => {
    const hw = window.__hw!;
    const w = () => hw.world!() as W;
    hw.stepTicks!(60);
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
    return { at: performance.now(), world: JSON.parse(JSON.stringify(w())) as W };
  });
}

const dialog = (page: Page) => page.getByRole('dialog', { name: /couldn't cope\.$/ });

test('every stat from the run, the map framed beside it, then Play again starts a new game', async ({
  page,
}) => {
  const { world } = await endRun(page);
  expect(world.status).toBe('over');
  const { over } = world;
  const name = (id: number) =>
    stationName(
      world.seed,
      world.stations.find((s) => s.id === id)!,
    );
  const d = dialog(page);
  await expect(d).toBeVisible();
  await expect(d.getByRole('heading', { level: 2 })).toHaveText(`${name(over.cause)} couldn't cope.`);
  const score = await page.evaluate((n) => n.toLocaleString(), over.score);
  await expect(d).toHaveAccessibleDescription(new RegExp(`^${score}.*passengers delivered`));
  const weeks = Math.floor(over.ticks / 4200);
  const days = Math.floor((over.ticks % 4200) / 600);
  const n = (k: number, one: string) => `${k} ${one}${k === 1 ? '' : 's'}`;
  const lasted = [weeks && n(weeks, 'week'), (days || !weeks) && n(days, 'day')].filter(Boolean).join(' ');
  await expect(d.getByRole('region', { name: 'Duration' })).toContainText(lasted);
  const busiest = d.getByRole('region', { name: 'Busiest stations' }).getByRole('listitem');
  await expect(busiest).toHaveCount(3);
  for (const [i, id] of over.busiest.entries()) await expect(busiest.nth(i)).toContainText(name(id));
  const lines = d.getByRole('region', { name: 'Most-used lines' }).getByRole('listitem');
  await expect(lines).toHaveText([/^Ember\s*100\s%$/]);
  await expect(page.getByRole('button', { name: 'Play again' })).toBeFocused();
  await expect(page.locator('[data-hud]')).toHaveCSS('opacity', '0');

  // Every station is on screen, clear of the panel
  const fit = await page.evaluate(() => {
    const hw = window.__hw!;
    const panel = document.querySelector('dialog[open]')!.getBoundingClientRect();
    const at = (hw.world!() as W).stations.map((s) => hw.camera!.worldToScreen(s.pos, { x: 0, y: 0 }));
    return { panel: { top: panel.top, left: panel.left }, w: innerWidth, at };
  });
  for (const p of fit.at) {
    expect(p.x).toBeGreaterThan(0);
    expect(p.y).toBeGreaterThan(0);
    expect(p.x < fit.panel.left || p.y < fit.panel.top).toBe(true);
  }

  await page.keyboard.press('Escape');
  await expect(d).toBeVisible();
  const t0 = Date.now();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(d).toBeHidden();
  await expect.poll(() => page.evaluate(() => (window.__hw!.world!() as W).status)).toBe('running');
  expect(Date.now() - t0).toBeLessThan(1000);
  expect(await page.evaluate(() => (window.__hw!.world!() as W).tick)).toBeLessThan(120);
  await expect(page.locator('[data-hud]')).toHaveCSS('opacity', '1');
});

test('Share uses the share sheet where there is one, and the clipboard where not', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { shared?: unknown; copied?: string };
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (d: unknown) => void (w.shared = d),
    });
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (t: string) => void (w.copied = t) },
    });
  });
  const { world } = await endRun(page);
  const d = dialog(page);
  const score = await page.evaluate((n) => n.toLocaleString(), world.over.score);
  const lasted = (await d.getByRole('region', { name: 'Duration' }).getByRole('paragraph').textContent())!;
  const text = `Linesmith · Verrow · ${score} passengers · ${lasted}`;
  const url = new URL('/?city=verrow&seed=7', page.url()).href;

  await d.getByRole('button', { name: 'Share' }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { shared?: unknown }).shared))
    .toEqual({ text, url });
  await expect(d.getByRole('button', { name: 'Share' })).toBeVisible(); // the sheet was the feedback

  await page.evaluate(() => Object.defineProperty(navigator, 'share', { value: undefined }));
  await d.getByRole('button', { name: 'Share' }).click();
  await expect(d.getByRole('button', { name: 'Copied' })).toBeVisible();
  await expect(d.getByRole('status')).toHaveText('Copied');
  expect(await page.evaluate(() => (window as unknown as { copied?: string }).copied)).toBe(
    `${text}\n${url}`,
  );
  await expect(d.getByRole('button', { name: 'Share' })).toBeVisible({ timeout: 4000 });
});

test('a game delivering 500 opens Seven Fords: the panel says so, and City Select has it open', async ({
  page,
}) => {
  await openGame(page);
  await page.evaluate(() => {
    type L = { stats: { delivered: number }; stations: { crowd: number; waiting: object[] }[] };
    const hw = window.__hw!;
    hw.stepTicks!(60);
    const w = hw.world!() as L;
    w.stats.delivered = 500; // test setup: a good run, ended by the first station overflowing
    w.stations[0]!.crowd = 1;
    for (let i = 0; i < 20; i++)
      w.stations[0]!.waiting.push({ id: 9000 + i, dest: 'off', origin: 1, bornTick: 0 });
    hw.stepTicks!(1);
  });
  await expect(dialog(page)).toContainText('Seven Fords is open now. Find it in City Select.');
  await dialog(page).getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'New game' }).click();
  await expect(page.getByRole('button', { name: /^Seven Fords/ })).not.toHaveAttribute(
    'aria-disabled',
    'true',
  );
  const highmere = page.getByRole('button', { name: /Highmere/ });
  await expect(highmere).toHaveAttribute('aria-disabled', 'true');
  await expect(highmere).toContainText('Last 10 weeks in one game');
});

test('Menu goes back to the main menu', async ({ page }) => {
  await endRun(page);
  await dialog(page).getByRole('button', { name: 'Menu' }).click();
  await expect(page.getByRole('button', { name: 'New game' })).toBeVisible();
});

test.describe('with motion', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('the sequence plays in order and is over within 2.5 s', async ({ page }) => {
    const { at } = await endRun(page);
    // Done: the camera has landed and no animation is left on the panel
    const done = await page.waitForFunction(
      () => {
        const d = document.querySelector('dialog[open]');
        const again = d && [...d.querySelectorAll('button')].find((b) => b.textContent === 'Play again');
        const shown = again && getComputedStyle(again.parentElement!).opacity === '1';
        return shown && !d.getAnimations({ subtree: true }).length ? performance.now() : 0;
      },
      undefined,
      { polling: 'raf' },
    );
    expect(((await done.jsonValue()) as number) - at).toBeLessThan(2500);
  });
});

test('week by week, lines and stations open under the panel, and the chart reads by pointer, keys or table', async ({
  page,
}, info) => {
  const weeks = 5;
  await openGame(page);
  await page.evaluate((weeks) => {
    type L = W & {
      stats: { weekly: object[] };
      stations: (S & { crowd: number; waiting: object[] })[];
    };
    const hw = window.__hw!;
    hw.stepTicks!(5);
    const w = hw.world!() as L;
    hw.queue!({ t: 'line.create', stops: w.stations.slice(0, 2).map((s) => s.id) });
    hw.stepTicks!(60);
    // Test setup: five weeks' snapshots, as a longer run would have left, then the first station overflows
    for (let i = 1; i <= weeks; i++)
      w.stats.weekly.push({ delivered: 40 * i * i, waiting: 5 * i, lines: 2, trains: 2 });
    w.stations[2]!.crowd = 1;
    for (let i = 0; i < 20; i++)
      w.stations[2]!.waiting.push({ id: 9000 + i, dest: 'off', origin: 1, bornTick: 0 });
    hw.stepTicks!(1);
  }, weeks);
  const panel = dialog(page);
  await panel.getByText('Week by week', { exact: true }).click();
  const chart = panel.locator('figure svg');
  const tip = panel.locator('figure [aria-hidden]').filter({ hasText: 'Delivered that week' });
  await chart.hover({ position: { x: 50, y: 60 } }); // the left edge: week 1
  await expect(tip).toContainText('Week 1');
  await info.attach('week-by-week', {
    body: await panel.locator('figure').screenshot(),
    contentType: 'image/png',
  });
  await page.mouse.move(0, 0);
  await expect(tip).toHaveCount(0);
  await chart.focus(); // the keys start at the last week
  await expect(tip).toContainText(`Week ${weeks}`);
  await page.keyboard.press('ArrowLeft');
  await expect(tip).toContainText(`Week ${weeks - 1}`);
  await page.keyboard.press('Home');
  await expect(tip).toContainText('Week 1');
  await panel.getByRole('button', { name: 'View as table' }).click();
  const table = panel.getByRole('table', { name: /Passengers delivered each week/ });
  await expect(table.getByRole('row')).toHaveCount(weeks + 1);
  await expect(table.getByRole('rowheader', { name: `Week ${weeks}` })).toBeVisible();
  await panel.getByText('Lines', { exact: true }).click();
  await expect(panel.getByRole('rowheader', { name: 'Ember' })).toBeVisible();
  await panel.getByText('Stations', { exact: true }).click();
  await expect(panel.getByRole('columnheader', { name: 'Over capacity' })).toBeVisible();

  // The same chart for the stored game on Stats, once the replay is kept
  await expect(panel.getByRole('button', { name: 'Watch replay' })).toBeEnabled();
  await panel.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Stats' }).click();
  const recent = page.getByRole('region', { name: 'Recent games' });
  await expect(recent.getByRole('heading', { name: /^Verrow/ })).toBeVisible();
  await recent.getByText('Week by week', { exact: true }).click();
  await recent.getByRole('button', { name: 'View as table' }).click();
  await expect(recent.getByRole('table').getByRole('row')).toHaveCount(weeks + 1);
});
