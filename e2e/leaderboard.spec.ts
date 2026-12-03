// The leaderboard (DAILY-004), against the real server (`npm run server`, started with the test build): a challenge
// run is posted only when the player asks, a post made offline goes when Daily Dispatch next opens, a doctored run is
// refused, and the board shows the verified one under the device's made-up handle.
import type { World } from '../src/sim/types';
import { expect, openMenu, scan, test } from './fixtures';

const SCORES = 'http://localhost:8787/scores';

test('a run posted offline reaches the board later; a doctored one never does', async ({ page, errors }) => {
  await page.clock.setFixedTime(new Date('2026-12-08T12:00:00Z')); // Verrow: deliver 350 within 10 weeks
  await openMenu(page);
  await page.evaluate(() => history.replaceState({ screen: 'game', params: { challenge: 'daily' } }, ''));
  await page.reload();
  await page.waitForFunction(() => (window.__hw?.world?.() as World | undefined)?.stations.length === 3);
  // An honest run: one line through the opening stations, until it ends
  await page.evaluate(() => {
    const hw = window.__hw!;
    const w = () => hw.world!() as World;
    hw.queue!({ t: 'line.create', stops: w().stations.map((s) => s.id) });
    for (let i = 0; i < 400 && w().status === 'running'; i++) {
      hw.stepTicks!(150);
      if (w().status === 'awaitingUpgrade') hw.queue!({ t: 'upgrade.choose', pick: 0 });
    }
  });
  const label = await page.evaluate(() => {
    const w = window.__hw!.world!() as World;
    return `${Math.min(w.stats.delivered, 350)} / 350 delivered by week 10`;
  });
  await page.route(SCORES, (r) => r.abort()); // offline
  await page.getByRole('button', { name: 'Post score' }).click();
  await expect(
    page.getByText("You're offline. It'll be posted next time you open Daily Dispatch."),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Posted' })).toBeDisabled();
  await page.unroute(SCORES);

  // A doctored run: deliveries set by hand. The server plays the replay and finds it doesn't end that way.
  await page.getByRole('button', { name: 'Play again' }).click();
  await page.waitForFunction(() => (window.__hw!.world!() as World).tick < 10);
  await page.evaluate(() => {
    const hw = window.__hw!;
    (hw.world!() as World).stats.delivered = 350;
    hw.stepTicks!(1);
  });
  const won = page.getByRole('dialog', { name: 'Challenge complete.' });
  await won.getByRole('button', { name: 'Post score' }).click();
  await expect(won.getByText("Not posted: the run doesn't play out as claimed.")).toBeVisible();

  await won.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Daily Dispatch' }).click();
  const me = await page.evaluate(() => localStorage.getItem('hw.handle.v1')!);
  const board = page.getByRole('region', { name: 'Today' }).getByRole('list', { name: 'Leaderboard' });
  const mine = board.getByRole('listitem').filter({ hasText: me });
  await expect(mine).toContainText(`${me} (you)`);
  await expect(mine).toContainText(label); // the honest run, sent once back online
  await expect(board).not.toContainText('350 / 350');
  expect(await page.evaluate(() => localStorage.getItem('hw.leaderboard.pending.v1'))).toBeNull();
  await scan(page, 'daily leaderboard');
  // The offline post and the refused one show in the console as failed loads: those two are expected
  const expected = /^Failed to load resource: (net::ERR_FAILED|the server responded with a status of 422 )/;
  errors.splice(0, errors.length, ...errors.filter((e) => !expected.test(e)));
});
