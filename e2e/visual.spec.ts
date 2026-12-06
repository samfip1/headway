// Visual regression (TEST-006): eight screens in all three themes at four sizes, against the baselines in
// e2e/__screenshots__. The phone size runs on the phone project (touch, coarse pointer), the rest on the desktop
// one. Renders are deterministic: seed 7, the network built at a fixed tick, the land grain from its own seeded
// generator, reduced motion, animations off and fonts loaded. A changed baseline takes `--update-snapshots` and a
// note in the PR saying what changed and why (D-140).
import type { Page } from '@playwright/test';
import { expect, newGame, openMenu, test } from './fixtures';

type W = { tick: number; status: string; stations: { id: number }[]; rules: { overflow: string } };
type G = { pause(): void; setWorld(w: unknown): void };

const THEMES = ['dusk', 'daylight', 'contrast'] as const;
const SIZES = [
  { width: 1440, height: 900, phone: false },
  { width: 1024, height: 768, phone: false },
  { width: 834, height: 1112, phone: false },
  { width: 390, height: 844, phone: true },
] as const;

/** The tick the network is built at, just after seed 7's fourth station opens (at 1 090). The test pauses the game
 *  long before it, and with no command before it the world there is the same however its ticks were stepped. */
const BUILT_AT = 1100;

/** A paused game on seed 7: two lines built at BUILT_AT, then a day and a half run. First Commute counts as earned
 *  already, so it shows no toast: a toast leaves after 3 s of real time, so a slow machine's shot would differ. */
async function game(page: Page) {
  await page.addInitScript(() => {
    history.replaceState(history.state, '', '/?seed=7');
    localStorage.setItem('hw.achievements.v1', JSON.stringify({ v: 1, got: { 'first-commute': 1 } }));
  });
  await openMenu(page);
  await newGame(page);
  await page.waitForFunction(() => window.__hw?.game);
  await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeVisible();
  await page.evaluate((at) => {
    const hw = window.__hw!;
    const w = () => hw.world!() as W;
    (hw.game as G).pause();
    if (w().tick > at) throw new Error(`the loop ran to tick ${w().tick}, past ${at}`);
    hw.stepTicks!(at - w().tick);
    const [a, b, c, d] = w().stations.map((s) => s.id);
    hw.queue!({ t: 'line.create', stops: [a, b, c] });
    hw.queue!({ t: 'line.create', stops: [d, b] });
    hw.stepTicks!(900);
  }, BUILT_AT);
  // The camera fits the map clear of the HUD, whose top row on a phone grows and shrinks with the clock's text.
  // Auto-fit only zooms out and pans the least way, so where it stops depends on which HUD it fitted against first,
  // and under load that order varies (UI-023). Once the HUD shows this tick and its insets have reached the camera
  // (two frames), the camera goes back to where it opened and frames the map once.
  await expect(page.getByText('Thu, Week 1', { exact: true })).toBeVisible();
  await page.evaluate(async () => {
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    await frame();
    await frame();
    const { w, h } = (window.__hw!.world!() as { city: { bounds: { w: number; h: number } } }).city.bounds;
    Object.assign(window.__hw!.camera!, { x: w / 2, y: h / 2, zoom: 1 });
    await frame();
  });
}

/** Run the game on, picking the first upgrade each week, until `done`. */
const runUntil = (page: Page, done: 'awaitingUpgrade' | 'over') =>
  page.evaluate((done) => {
    const hw = window.__hw!;
    const w = () => hw.world!() as W;
    if (done === 'awaitingUpgrade') w().rules.overflow = 'ignore'; // the week must end, not the game
    for (let i = 0; i < 400 && w().status !== done; i++) {
      if (w().status === 'awaitingUpgrade') hw.queue!({ t: 'upgrade.choose', pick: 0 });
      hw.stepTicks!(150);
    }
  }, done);

/** Trains and passengers drawn on their tick, not part way to the next (setWorld zeroes the loop's leftover time). */
const still = (page: Page) => page.evaluate(() => (window.__hw!.game as G).setWorld(window.__hw!.world!()));

const SCREENS: Record<string, (page: Page) => Promise<unknown>> = {
  menu: (page) => openMenu(page),
  'city-select': async (page) => {
    await openMenu(page);
    await page.getByRole('button', { name: 'New game' }).click();
    await expect(page.getByRole('button', { name: 'Start Verrow' })).toBeVisible();
  },
  game: async (page) => {
    await game(page);
    await still(page);
  },
  upgrade: async (page) => {
    await game(page);
    await runUntil(page, 'awaitingUpgrade');
    await expect(page.getByRole('dialog', { name: 'Week 1 complete' })).toBeVisible();
    await still(page);
  },
  pause: async (page) => {
    await game(page);
    await still(page);
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Paused' })).toBeVisible();
  },
  'game-over': async (page) => {
    await game(page);
    await runUntil(page, 'over');
    await expect(page.getByRole('dialog', { name: /couldn't cope\.$/ })).toBeVisible();
    await still(page);
  },
  settings: async (page) => {
    await openMenu(page);
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible();
  },
  gallery: async (page) => {
    await page.goto('/?dev=ui');
    await expect(page.getByRole('heading', { name: 'Gallery' })).toBeVisible();
    // The sheet scrolls inside itself, so a full-page shot would show its first screen: make the window as tall
    const tall = await page.evaluate(() =>
      Math.max(...[...document.querySelectorAll('*')].map((e) => e.scrollHeight)),
    );
    await page.setViewportSize({ width: page.viewportSize()!.width, height: tall });
  },
};

for (const { width, height, phone } of SIZES)
  test.describe(`${width}×${height}`, () => {
    test.skip(({ isMobile }) => isMobile !== phone, phone ? 'phone size' : 'desktop sizes');
    test.use({ viewport: { width, height } });

    for (const theme of THEMES)
      test.describe(theme, () => {
        // Saved settings set the theme before the first paint, so every surface (and the gallery's own switch) agrees
        test.beforeEach(({ page }) =>
          page.addInitScript(
            (theme) => localStorage.setItem('hw.settings.v1', JSON.stringify({ v: 1, theme })),
            theme,
          ),
        );

        for (const [name, open] of Object.entries(SCREENS))
          test(name, async ({ page }) => {
            await open(page);
            await page.evaluate(() => document.fonts.ready);
            await expect(page).toHaveScreenshot(`${name}-${theme}-${width}x${height}.png`);
          });
      });
  });
