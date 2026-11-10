// The whole MVP in one run (TEST-005), through the real UI on a fixed seed: menu, Verrow, a line drawn by pointer,
// 4×, a delivery, the first weekly upgrade by key, a forced game over and its stats, then Play again. Every long
// wait goes through __hw.stepTicks, so the run is the same each time and takes a few seconds.
import type { Page } from '@playwright/test';
import { stationName } from '../src/sim/names';
import { drag, expect, openGame, openPanel, stationsOnPage, test } from './fixtures';

type W = {
  seed: number;
  tick: number;
  status: string;
  stations: { id: number; pos: { x: number; y: number }; symbol: 'res' }[];
  lines: { id: number; stops: number[] }[];
  stats: { delivered: number };
  over: { score: number; ticks: number; cause: number; busiest: number[] };
};
const world = (page: Page) => page.evaluate(() => window.__hw!.world!() as W);

/** Steps the sim until `until` holds or the run stops running. Each new station joins the nearer end of the
 *  drawn line, so the network keeps up and the run reaches its first week's end. */
const runUntil = (page: Page, until: 'delivered' | 'weekEnd') =>
  page.evaluate((until) => {
    const hw = window.__hw!;
    const w = () => hw.world!() as W;
    const done = () => (until === 'delivered' ? w().stats.delivered > 0 : w().status !== 'running');
    for (let n = 0; n < 1000 && w().status === 'running' && !done(); n++) {
      const [l] = w().lines;
      const at = (id: number) => w().stations.find((s) => s.id === id)!.pos;
      const fresh = w().stations.find((s) => !l!.stops.includes(s.id));
      if (fresh) {
        const d = (id: number) => Math.hypot(at(id).x - fresh.pos.x, at(id).y - fresh.pos.y);
        const end = d(l!.stops[0]!) < d(l!.stops.at(-1)!) ? 'head' : 'tail';
        hw.queue!({ t: 'line.extend', line: l!.id, end, stop: fresh.id });
      }
      hw.stepTicks!(20);
    }
    return w().status;
  }, until);

test('menu to game over and back, through the real UI', async ({ page }) => {
  await page.addInitScript(() => history.replaceState(history.state, '', '/?seed=7'));

  // 1. Menu → New game → Verrow
  await openGame(page);

  // 2. Once the opening three are up, pause so nothing moves under the pointer, and drag a line through them
  await expect.poll(async () => (await world(page)).stations.length).toBeGreaterThanOrEqual(3);
  await page.keyboard.press('Space');
  await expect.poll(() => page.evaluate(() => (window.__hw!.game as { paused: boolean }).paused)).toBe(true);
  await page.evaluate(() => new Promise(requestAnimationFrame)); // the camera has framed the stations
  const stops = await stationsOnPage(page, 3);
  expect(stops).toHaveLength(3);
  await drag(page, stops);
  const [line] = (await world(page)).lines;
  expect(line?.stops).toEqual(stops.map((s) => s.id));

  // 3. 4×, and on until someone gets where they were going
  await openPanel(page, 'Speed');
  const speed = page.getByRole('group', { name: 'Speed' });
  await speed.getByText('4×').click();
  await expect(speed.getByRole('radio', { name: '4×' })).toBeChecked();
  expect(await runUntil(page, 'delivered')).toBe('running');
  await expect(page.getByText(/^[1-9][\d,]* delivered$/)).toBeVisible();

  // 4. The week ends; 1 takes the first upgrade and the clock runs on
  expect(await runUntil(page, 'weekEnd')).toBe('awaitingUpgrade');
  const offer = page.getByRole('dialog', { name: 'Week 1 complete' });
  await expect(offer).toBeVisible();
  await page.keyboard.press('1');
  await expect(offer).toBeHidden();
  const resumed = await world(page);
  expect(resumed.status).toBe('running');
  await expect.poll(async () => (await world(page)).tick).toBeGreaterThan(resumed.tick);

  // 5. Force game over: the network stops growing, so the stations off it overcrowd
  const ended = await page.evaluate(() => {
    const hw = window.__hw!;
    const w = () => hw.world!() as W;
    for (let i = 0; i < 400 && w().status !== 'over'; i++) {
      if (w().status === 'awaitingUpgrade') hw.queue!({ t: 'upgrade.choose', pick: 0 });
      hw.stepTicks!(150);
    }
    return JSON.parse(JSON.stringify(w())) as W;
  });
  expect(ended.status).toBe('over');

  // 6. The game-over stats are the run's
  const { over } = ended;
  expect(over.score).toBeGreaterThan(0);
  const name = (id: number) =>
    stationName(
      ended.seed,
      ended.stations.find((s) => s.id === id)!,
    );
  const dialog = page.getByRole('dialog', { name: `${name(over.cause)} couldn't cope.` });
  await expect(dialog).toBeVisible();
  const score = await page.evaluate((n) => n.toLocaleString(), over.score);
  await expect(dialog).toHaveAccessibleDescription(new RegExp(`^${score}.*passengers delivered`));
  const weeks = Math.floor(over.ticks / 4200);
  expect(weeks).toBeGreaterThanOrEqual(1);
  await expect(dialog.getByRole('region', { name: 'Duration' })).toContainText(
    `${weeks} week${weeks === 1 ? '' : 's'}`,
  );
  const busiest = dialog.getByRole('region', { name: 'Busiest stations' }).getByRole('listitem');
  await expect(busiest).toHaveText(over.busiest.map((id) => new RegExp(name(id))));
  await expect(dialog.getByRole('region', { name: 'Most-used lines' }).getByRole('listitem')).not.toHaveCount(
    0,
  );

  // 7. Play again: a fresh run in the same city
  await dialog.getByRole('button', { name: 'Play again' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await world(page)).status).toBe('running');
  const fresh = await world(page);
  expect(fresh.lines).toEqual([]);
  expect(fresh.stats.delivered).toBe(0);
  await expect(page.getByText('0 delivered')).toBeVisible();
});
