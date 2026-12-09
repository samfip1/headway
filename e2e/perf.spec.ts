// The performance overlay (PERF-001): `?perf` shows it in any build, with every tech spec §15 figure it covers;
// without it, a production build has no overlay; Shift+P toggles it.
import type { Page } from '@playwright/test';
import { expect, newGame, openGame, openStress, record, test } from './fixtures';

async function openWithPerf(page: Page) {
  await page.goto('/?perf');
  await page.waitForFunction(() => window.__hw?.ready);
  await newGame(page);
  await page.waitForFunction(() => window.__hw?.game);
}

test('?perf shows the overlay with FPS, frame, sim, render, React and world figures', async ({ page }) => {
  await openWithPerf(page);
  const overlay = page.locator('[data-perf]');
  await expect(overlay).toBeVisible();
  await expect(overlay).toHaveText(
    new RegExp(
      [
        String.raw`fps\t\d+, worst frame \d+\.\d ms`,
        String.raw`frame\t\d+\.\d ms`,
        String.raw`sim\t\d+\.\d\d ms, \d+\.\d ticks`,
        String.raw`render\t\d+\.\d\d ms`,
        String.raw`react\t(\d+ commits/s|dev builds only)`,
        String.raw`world\t\d+ stations, \d+ trains, \d+ passengers`,
      ].join('\n'),
    ),
  );
  // A plausible frame rate, not a placeholder
  const fps = Number((await overlay.textContent())!.match(/fps\t(\d+)/)![1]);
  expect(fps).toBeGreaterThan(10);
  await page.keyboard.press('Shift+P');
  await expect(overlay).toBeHidden();
  await page.keyboard.press('Shift+P');
  await expect(overlay).toBeVisible();
});

test('without ?perf, a production build has no overlay at all', async ({ page }) => {
  await openGame(page);
  await page.keyboard.press('Shift+P');
  await expect(page.locator('[data-perf]')).toHaveCount(0);
});

// The reference scenario (PERF-002, tech spec §15): `?scenario=stress` is 60 stations, 7 lines, 28 trains and about
// 600 passengers at 4×. Each test records 10 s of frames as the game hands them to the overlay, prints the figures
// and attaches them to the report, and checks them against the targets.
const RECORD_MS = 10_000;

/** p95 frame (nearest rank), mean render and sim ms, fps, and what the world held at the end. */
async function figures(page: Page, frames: [number, number, number][]) {
  const sorted = frames.map((f) => f[0]).sort((a, b) => a - b);
  const sum = (i: number) => frames.reduce((a, f) => a + f[i]!, 0);
  const world = await page.evaluate(() => {
    const w = window.__hw!.world!() as {
      stations: { waiting: unknown[] }[];
      trains: { riders: unknown[] }[];
    };
    const riders = [...w.stations.map((s) => s.waiting), ...w.trains.map((t) => t.riders)];
    return { stations: w.stations.length, trains: w.trains.length, passengers: riders.flat().length };
  });
  const round = (x: number) => Math.round(x * 100) / 100;
  return {
    frames: frames.length,
    fps: round((frames.length * 1000) / sum(0)),
    p95FrameMs: round(sorted[Math.ceil(sorted.length * 0.95) - 1]!),
    worstFrameMs: round(sorted.at(-1)!),
    renderMs: round(sum(2) / frames.length),
    simMs: round(sum(1) / frames.length),
    ...world,
  };
}

test('reference scenario, desktop: 60 fps at p95 and render within 6 ms', async ({ page }, info) => {
  test.skip(info.project.name !== 'chrome-desktop', 'measured once, in desktop Chrome');
  test.setTimeout(60_000);
  await openStress(page);
  const f = await figures(page, await record(page, RECORD_MS));
  console.log(`reference scenario, desktop: ${JSON.stringify(f)}`);
  await info.attach('perf-desktop.json', {
    body: JSON.stringify(f, null, 2),
    contentType: 'application/json',
  });
  expect(f.stations).toBe(60);
  expect(f.trains).toBe(28);
  expect(f.p95FrameMs).toBeLessThan(25); // a missed 60 Hz vsync shows as a 33 ms frame
  expect(f.renderMs).toBeLessThan(6);
});

test('reference scenario, phone stand-in (CPU 4× slower): 45 fps and render within 12 ms', async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== 'chrome-phone',
    'CPU throttling needs Chromium; measured once, at phone size',
  );
  test.setTimeout(60_000);
  const cdp = await page.context().newCDPSession(page);
  await openStress(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const f = await figures(page, await record(page, RECORD_MS));
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  console.log(`reference scenario, phone stand-in: ${JSON.stringify(f)}`);
  await info.attach('perf-phone.json', { body: JSON.stringify(f, null, 2), contentType: 'application/json' });
  // 4× slower than a shared 2-core CI runner is far slower than a phone, so there the frame rate measures the runner.
  // The render budget, our own work, still holds everywhere.
  if (!process.env.CI) expect(f.fps).toBeGreaterThanOrEqual(45);
  expect(f.renderMs).toBeLessThan(12);
});

test('the menu is ready within 2 s on fast 4G', async ({ page }, info) => {
  test.skip(info.project.name !== 'chrome-desktop', 'network emulation needs Chromium');
  const cdp = await page.context().newCDPSession(page);
  // 9 Mbps down, 1.5 Mbps up, 165 ms latency; a fresh context, so nothing is cached
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 165,
    downloadThroughput: 9_000_000 / 8,
    uploadThroughput: 1_500_000 / 8,
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'New game' })).toBeEnabled();
  const ms = Math.round(await page.evaluate(() => performance.now()));
  console.log(`menu ready on fast 4G: ${ms} ms`);
  await info.attach('menu-ready.json', { body: JSON.stringify({ ms }), contentType: 'application/json' });
  expect(ms).toBeLessThan(2000);
});
