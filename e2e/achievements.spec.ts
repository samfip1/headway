// Achievements (PROG-007, UI-020): one earned in play comes as a toast and is kept; one earned as the run ends shows
// on the game-over panel; the Achievements screen shows both earned, the rest with their progress, and the secret
// ones as "???". Toasts stack at most 3 deep and never catch a tap.
import { expect, openGame, openMenu, test } from './fixtures';

type W = {
  stats: { delivered: number };
  stations: { id: number; crowd: number; waiting: object[] }[];
};

test('the first delivery is a toast, a game ending at 500 lists Five Hundred, and both show as earned', async ({
  page,
}) => {
  await openGame(page);
  await page.evaluate(() => {
    const hw = window.__hw!;
    hw.stepTicks!(5); // the opening stations come in on the first tick
    const ids = (hw.world!() as W).stations.map((s) => s.id);
    hw.queue!({ t: 'line.create', stops: ids.slice(0, 2) });
    hw.stepTicks!(1);
    (hw.world!() as W).stats.delivered = 1; // test setup: someone got where they were going
    hw.stepTicks!(60); // the line's train sets off, so a batch of events comes and the checks run
  });
  const toast = page.locator('[data-toast]').getByText('Achievement: First Commute');
  await expect(toast).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Achievement: First Commute' })).toBeAttached(); // read out
  expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage['hw.achievements.v1']).got))).toEqual([
    'first-commute',
  ]);
  await expect(toast).toHaveCount(0, { timeout: 5000 }); // gone after 3 s
  await page.evaluate(() => {
    const hw = window.__hw!;
    const w = hw.world!() as W;
    w.stats.delivered = 500; // and a good run, ended by the first station overflowing
    w.stations[0]!.crowd = 1;
    for (let i = 0; i < 20; i++)
      w.stations[0]!.waiting.push({ id: 9000 + i, dest: 'off', origin: 1, bornTick: 0 });
    hw.stepTicks!(1);
  });
  const panel = page.getByRole('dialog', { name: /couldn't cope\.$/ });
  await expect(panel).toContainText('Five Hundred');
  await expect(panel).not.toContainText('First Commute'); // already earned
  await panel.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Achievements' }).click();
  const card = (name: string) =>
    page.getByRole('listitem').filter({ has: page.getByRole('heading', { name }) });
  await expect(card('First Commute')).toContainText(/Earned .*\d{4}/);
  await expect(card('Five Hundred')).toContainText(/Earned .*\d{4}/);
});

test('the grid: earned with its day, the rest with progress where the records can tell, secrets hidden', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'hw.achievements.v1',
      JSON.stringify({ v: 1, got: { 'loop-line': Date.UTC(2026, 11, 8, 12) } }),
    );
    localStorage.setItem(
      'hw.records.v1',
      JSON.stringify({
        v: 1,
        best: { 'verrow/classic': 312 },
        played: 2,
        delivered: 400,
        longestWeeks: 6.5,
        unlocked: [],
      }),
    );
  });
  await openMenu(page);
  await page.getByRole('button', { name: 'Achievements' }).click();
  await expect(page.getByText('1 of 15 earned')).toBeVisible();
  const card = (name: string | RegExp) =>
    page.getByRole('listitem').filter({ has: page.getByRole('heading', { name }) });
  await expect(card('Loop Line')).toContainText(/Earned (8 December|December 8,) 2026/);
  await expect(card('Five Hundred').getByRole('progressbar')).toHaveAttribute('aria-valuenow', '312');
  await expect(card('Five Hundred')).toContainText('312 of 500');
  await expect(card('Fifteen Weeks')).toContainText('6 of 15');
  await expect(card('Every City')).toContainText('1 of 4');
  await expect(card('Six Lines').getByRole('progressbar')).toHaveCount(0); // nothing stored says how close
  await expect(card('???')).toHaveCount(2);
  await expect(page.getByText('Close Call')).toHaveCount(0);
});

test('toasts stack at most 3 deep, newest last, and let taps through', async ({ page }) => {
  await openGame(page);
  await page.evaluate(() => {
    for (let i = 1; i <= 5; i++) dispatchEvent(new CustomEvent('hw:toast', { detail: `Notice ${i}` }));
  });
  const toasts = page.locator('[data-toast] [role=status] > *');
  await expect(toasts).toHaveText(['Notice 3', 'Notice 4', 'Notice 5']);
  expect(await toasts.first().evaluate((e) => getComputedStyle(e).pointerEvents)).toBe('none');
  await expect(toasts).toHaveCount(0, { timeout: 5000 });
});
