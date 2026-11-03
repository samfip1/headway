// The top bar (UI-010): Space and the speed control drive the clock, the clock forecasts the next rush (TIDES-003),
// the crowding chip follows the worst timer and shows each station in turn, and the score counts up without a single
// React commit.
import type { Page } from '@playwright/test';
import { expect, openGame, openPanel, scan, test } from './fixtures';

type W = { tick: number; status: string; stats: { delivered: number }; stations: S[] };
type S = { id: number; pos: { x: number; y: number }; crowd: number };
type G = { pause(): void };

const tick = (page: Page) => page.evaluate(() => (window.__hw!.world!() as W).tick);
const speed = (page: Page) => page.getByRole('group', { name: 'Speed' });

/** Ticks per second of real time, measured in the page over `ms`. */
const rate = (page: Page, ms = 1000) =>
  page.evaluate(async (ms) => {
    const w = window.__hw!.world!() as W;
    const t0 = w.tick;
    const s0 = performance.now();
    await new Promise((r) => setTimeout(r, ms));
    return ((w.tick - t0) * 1000) / (performance.now() - s0);
  }, ms);

test('Space pauses and resumes, even with a speed just picked by mouse', async ({ page }) => {
  await openGame(page);
  await openPanel(page, 'Speed');
  await speed(page).getByText('2×').click(); // leaves the 2× radio focused
  await page.keyboard.press('Space');
  await expect(speed(page).getByRole('radio', { name: 'Pause' })).toBeChecked();
  const t = await tick(page);
  await page.waitForTimeout(400);
  expect(await tick(page)).toBe(t);
  await page.keyboard.press('Space');
  await expect(speed(page).getByRole('radio', { name: '2×' })).toBeChecked(); // back at the speed it had
  await expect.poll(() => tick(page)).toBeGreaterThan(t);
});

test('[ and ] step along the speed control, stopping at each end', async ({ page }) => {
  await openGame(page);
  await openPanel(page, 'Speed');
  const checked = (name: string) => expect(speed(page).getByRole('radio', { name })).toBeChecked();
  await checked('1×');
  for (const [key, name] of [
    [']', '2×'],
    [']', '4×'],
    [']', '4×'],
    ['[', '2×'],
    ['[', '1×'],
    ['[', 'Pause'],
    ['[', 'Pause'],
    [']', '1×'],
  ] as const) {
    await page.keyboard.press(key);
    await checked(name);
  }
});

test('4× runs about four times as many ticks a second as 1×', async ({ page }) => {
  await openGame(page);
  await openPanel(page, 'Speed');
  const one = await rate(page);
  await speed(page).getByText('4×').click();
  const four = await rate(page);
  expect(one).toBeGreaterThan(20); // TICK_HZ is 30
  expect(four / one).toBeGreaterThan(3.4);
  expect(four / one).toBeLessThan(4.6);
});

test('with Living City on, the clock says when a rush is coming and while it is on', async ({ page }) => {
  await openGame(page);
  const clock = page.locator('[data-island]').filter({ hasText: /Week \d/ });
  const at = (t: number) =>
    page.evaluate((t) => {
      (window.__hw!.world!() as W).tick = t - 1; // test setup: the clock moved on, nothing else
      window.__hw!.stepTicks!(1);
    }, t);
  await at(30); // Monday's dawn
  await expect(clock).toContainText('Morning rush soon');
  await scan(page, 'clock, rush coming');
  await at(150);
  await expect(clock).toContainText(/Morning rush$/);
  await at(285);
  await expect(clock).toContainText('Evening rush soon');
  await at(540);
  await expect(clock).not.toContainText('rush');
});

test('the crowding chip follows the worst timer, and each click shows a crowding station', async ({
  page,
}) => {
  await openGame(page);
  const chip = page.getByRole('button', { name: /stations? crowding$/ });
  await expect(chip).toHaveCount(0);
  // With no lines, the opening stations fill up; run until the worst timer passes 80 %, short of game over.
  const worst = await page.evaluate(() => {
    const hw = window.__hw!;
    (hw.game as G).pause();
    // The real week 1 takes most of the week to fill a station; 8× demand does it in about a minute.
    (hw.world!() as { rules: { demandScale: number } }).rules.demandScale = 8;
    const max = () => Math.max(0, ...(hw.world!() as W).stations.map((s) => s.crowd));
    for (let i = 0; i < 2000 && max() < 0.85; i++) hw.stepTicks!(10);
    return max();
  });
  expect(worst).toBeGreaterThanOrEqual(0.8);
  expect(worst).toBeLessThan(1);
  await expect(chip).toBeVisible();
  await expect(chip).toHaveAttribute('data-level', 'danger');
  await scan(page, 'crowding chip');
  const crowding = await page.evaluate(() =>
    (window.__hw!.world!() as W).stations.filter((s) => s.crowd > 0).map((s) => s.id),
  );
  await expect(chip).toHaveAccessibleName(
    crowding.length === 1 ? '1 station crowding' : `${crowding.length} stations crowding`,
  );
  // Zoom in on a far corner, then each click centres the next crowding station (as far as the edge allows).
  const offCentre = () =>
    page.evaluate(() => {
      const hw = window.__hw!;
      const cam = hw.camera!;
      return (hw.world!() as W).stations
        .filter((s) => s.crowd > 0)
        .map((s) => {
          const p = cam.worldToScreen(s.pos, { x: 0, y: 0 });
          return Math.hypot(p.x - cam.w / 2, p.y - cam.h / 2);
        });
    });
  await page.evaluate(() => {
    const cam = window.__hw!.camera!;
    cam.zoomAt(0, 0, 3);
  });
  const before = await offCentre();
  await chip.click();
  const after = await offCentre();
  expect(after[0]).toBeLessThan(before[0]!);
  const vp = page.viewportSize()!;
  expect(after[0]).toBeLessThan(Math.min(vp.width, vp.height) / 2);
});

test.describe('score', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('counts up over 400 ms, never backward, with no React commit', async ({ page }) => {
    // A minimal React DevTools hook: React calls onCommitFiberRoot on every commit, in any build.
    await page.addInitScript(() => {
      const w = window as unknown as { __commits: number; __REACT_DEVTOOLS_GLOBAL_HOOK__: object };
      w.__commits = 0;
      w.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
        supportsFiber: true,
        renderers: new Map(),
        inject: () => 1,
        checkDCE() {},
        onCommitFiberRoot: () => void w.__commits++,
        onCommitFiberUnmount() {},
        onPostCommitFiberRoot() {},
      };
    });
    await openGame(page);
    await page.evaluate(() => (window.__hw!.game as G).pause());
    await expect(page.getByText('0 delivered')).toBeVisible();
    await page.waitForTimeout(300); // let the pause and any first-show work settle
    const seen = await page.evaluate(async () => {
      const w = window as unknown as { __commits: number };
      const hw = window.__hw!;
      const el = [...document.querySelectorAll('[data-hud] span')].find((s) =>
        s.textContent?.endsWith('delivered'),
      )!;
      const wired = w.__commits; // opening the game committed, so the hook is counting
      w.__commits = 0;
      (hw.world!() as W).stats.delivered = 1200;
      hw.stepTicks!(0); // republishes the HUD
      const shown: string[] = [];
      const t0 = performance.now();
      while (performance.now() - t0 < 600) {
        shown.push(el.textContent!);
        await new Promise(requestAnimationFrame);
      }
      // A lower score (not something a game does) is ignored rather than counted down.
      (hw.world!() as W).stats.delivered = 5;
      hw.stepTicks!(0);
      await new Promise((r) => setTimeout(r, 100));
      return { shown, last: el.textContent, commits: w.__commits, wired };
    });
    const n = seen.shown.map((s) => Number(s.replace(/\D/g, '')));
    expect(n.every((x, i) => i === 0 || x >= n[i - 1]!)).toBe(true);
    expect(n.filter((x) => x > 0 && x < 1200).length).toBeGreaterThan(3); // it counted, not jumped
    expect(n.at(-1)).toBe(1200);
    expect(Number(seen.last!.replace(/\D/g, ''))).toBe(1200);
    expect(seen.wired).toBeGreaterThan(0);
    expect(seen.commits).toBe(0);
  });
});
