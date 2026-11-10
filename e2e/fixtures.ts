// Shared by every spec (D-60): the test hook's type, and a `test` that fails on any console error or uncaught
// exception unless the test takes the errors itself. One-time hints count as seen, so none sits over the map where a
// test presses; `test.use({ hints: true })` brings them back (PULSE-005).
import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type Page } from '@playwright/test';

// The part of window.__hw (src/engine/test-hook.ts) the specs use.
declare global {
  interface Window {
    __hw?: {
      ready: true;
      listeners: number;
      frames: number;
      crash?: () => void;
      game?: unknown;
      world?: () => unknown;
      hash?: () => string;
      lastHit?: { kind: string; id?: number };
      stepTicks?: (n: number) => void;
      camera?: {
        x: number;
        y: number;
        zoom: number;
        held: boolean;
        autoFit: boolean;
        nudge: boolean;
        w: number;
        h: number;
        centreOn(p: { x: number; y: number }): void;
        zoomAt(sx: number, sy: number, factor: number): void;
        worldToScreen(p: { x: number; y: number }, out: { x: number; y: number }): { x: number; y: number };
        screenToWorld(p: { x: number; y: number }, out: { x: number; y: number }): { x: number; y: number };
      };
      view?: {
        pulse: {
          on: boolean;
          heat: boolean | null;
          heatOff?: boolean;
          load: boolean;
          flows: boolean;
          sampler: { samples: number; stressed: Int32Array; overloaded: Int32Array; flows: Int32Array };
          label?: { text: string } | null;
        };
        hover: number | null;
        selected: number | null;
        line: number | null;
        patterns: boolean;
        numerals: boolean;
        chevrons: { station: number; x: number; y: number; r: number }[];
      };
      queue?: (cmd: { t: string } & Record<string, unknown>) => void;
      editor?: { draft(): import('@/sim/types').CityConfig; selection(): unknown };
      perf?: { frame(ms: number, simMs: number, ticks: number, renderMs: number): void };
      idb: typeof import('@/persist/idb');
      replayHash: (file: import('@/features/replay/format').ReplayFile) => Promise<string>;
      replayTrace: (file: import('@/features/replay/format').ReplayFile) => Promise<string[]>;
    };
  }
}

export const test = base.extend<{ errors: string[]; hints: boolean }>({
  hints: [false, { option: true }],
  context: async ({ context, hints }, run) => {
    if (!hints)
      await context.addInitScript(() =>
        localStorage.setItem(
          'hw.hints.v1',
          JSON.stringify({ v: 1, seen: ['pulse', 'pulse.load', 'pulse.heat'] }),
        ),
      );
    await run(context);
  },
  errors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('console', (m) => void (m.type() === 'error' && errors.push(m.text())));
      page.on('pageerror', (e) => void errors.push(e.message));
      await use(errors);
      expect(errors, 'console errors').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export async function openMenu(page: Page) {
  await page.goto('/');
  await page.waitForFunction(() => window.__hw?.ready);
  await expect(page.getByRole('heading', { name: 'Linesmith' })).toBeVisible();
}

/** From the menu: New game, then Start on City Select, in Verrow unless told otherwise. */
export async function newGame(page: Page, city = 'Verrow') {
  await page.getByRole('button', { name: 'New game' }).click();
  if (city !== 'Verrow') await page.getByRole('button', { name: new RegExp(`^${city}`) }).click();
  await page.getByRole('button', { name: `Start ${city}` }).click();
}

export async function openGame(page: Page) {
  await openMenu(page);
  await newGame(page);
  await expect(page.getByRole('application', { name: 'Metro map' })).toBeVisible();
  await page.waitForFunction(() => window.__hw?.game);
  // The HUD mounts a commit after the game exists, and brings its shortcuts.
  await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeVisible();
}

/** On phones the HUD's panels open from buttons (UI-019); elsewhere they are always there. */
export async function openPanel(page: Page, name: 'Lines' | 'Stock' | 'Speed' | 'Zen') {
  const toggle = page.locator('[data-hud] button[aria-expanded][aria-controls^="hud-"]', { hasText: name });
  if ((await toggle.count()) && (await toggle.getAttribute('aria-expanded')) === 'false')
    await toggle.click();
}

type Pt = { x: number; y: number };

/** The first `n` stations' ids and their points on the page: world to screen through the camera, plus the canvas's offset. */
export const stationsOnPage = (page: Page, n: number) =>
  page.evaluate((n) => {
    const hw = window.__hw!;
    const box = document.querySelector('canvas')!.getBoundingClientRect();
    return (hw.world!() as { stations: { id: number; pos: Pt }[] }).stations.slice(0, n).map((s) => {
      const p = hw.camera!.worldToScreen(s.pos, { x: 0, y: 0 });
      return { id: s.id, x: p.x + box.left, y: p.y + box.top };
    });
  }, n);

/** A real pointer drag through each point in turn. */
export async function drag(page: Page, [from, ...to]: Pt[]) {
  await page.mouse.move(from!.x, from!.y);
  await page.mouse.down();
  for (const p of to) await page.mouse.move(p.x, p.y, { steps: 12 });
  await page.mouse.up();
}

// Touch gestures (TEST-007). Playwright only taps, so drags and pinches go through CDP, which needs a page with
// touch: the phone project, or `hasTouch`.

/** Sets the fingers on the screen: each call lists every finger still down (the nth is finger n), and touchEnd
 *  with none lifts them all. */
export async function fingers(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  return (type: 'touchStart' | 'touchMove' | 'touchEnd', ...at: Pt[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.map((p, id) => ({ ...p, id })) });
}

/** One finger down at the first point, still for `hold` ms (then `held` runs, to look at the long press), then
 *  through each point in turn in 12 steps, and up. */
export async function swipe(page: Page, [from, ...to]: Pt[], hold = 0, held?: () => Promise<void>) {
  const touch = await fingers(page);
  await touch('touchStart', from!);
  if (hold) await page.waitForTimeout(hold);
  await held?.();
  let a = from!;
  for (const b of to) {
    for (let i = 1; i <= 12; i++)
      await touch('touchMove', { x: a.x + ((b.x - a.x) * i) / 12, y: a.y + ((b.y - a.y) * i) / 12 });
    a = b;
  }
  await touch('touchEnd');
}

/** The reference scenario (PERF-002): 60 stations, 7 lines and 28 trains at 4×, with the performance overlay. */
export async function openStress(page: Page) {
  await page.goto('/?scenario=stress&perf');
  await page.waitForFunction(() => window.__hw?.ready);
  await newGame(page);
  await page.waitForFunction(() => window.__hw?.perf && window.__hw.game);
}

/** Each frame's length, sim and render ms over `ms` of real time, as the game hands them to the overlay. */
export function record(page: Page, ms: number) {
  return page.evaluate(async (ms) => {
    const perf = window.__hw!.perf!;
    const frame = perf.frame;
    const out: [number, number, number][] = [];
    perf.frame = function (f, sim, ticks, render) {
      out.push([f, sim, render]);
      frame.call(this, f, sim, ticks, render);
    };
    await new Promise((done) => setTimeout(done, ms));
    perf.frame = frame;
    return out;
  }, ms);
}

/** From the menu: a game on Verrow with one line through the opening stations, run until it overcrowds, then back
 *  to the menu. Returns its score. */
export async function finishGame(page: Page, leaveBy = 'Menu') {
  await newGame(page);
  await page.waitForFunction(() => window.__hw?.game);
  const score = await page.evaluate(() => {
    type W = { status: string; stations: { id: number }[]; stats: { delivered: number } };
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
    return w().stats.delivered;
  });
  await page
    .getByRole('dialog', { name: /couldn't cope\.$/ })
    .getByRole('button', { name: leaveBy })
    .click();
  return score;
}

const THEMES = ['dusk', 'daylight', 'contrast'] as const;

/** A contrast failure's colours and ratio; nothing for other rules. */
const detail = (d: unknown) => {
  const c = d as { fgColor?: string; bgColor?: string; contrastRatio?: number } | null;
  return c?.fgColor ? `${c.fgColor} on ${c.bgColor} = ${c.contrastRatio}` : '';
};

/** axe on the page as it is now, in each theme, then the first theme back (A11Y-001). A serious or critical
 *  violation fails. Specs that open a surface for their own checks scan it there too (A11Y-005). */
export async function scan(page: Page, what: string) {
  for (const theme of THEMES) {
    // The theme cross-fade runs even under reduced motion: read the colours once it's done
    await page.evaluate(async (t) => {
      document.documentElement.dataset.theme = t;
      await Promise.allSettled(document.getAnimations().map((a) => a.finished));
    }, theme);
    // target-size is WCAG 2.2 AA (2.5.8) but off in axe by default (A11Y-005)
    const { violations } = await new AxeBuilder({ page })
      .options({ rules: { 'target-size': { enabled: true } } })
      .analyze();
    const bad = violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .flatMap((v) => v.nodes.map((n) => `${v.id} ${n.target.join(' ')} ${detail(n.any[0]?.data)}`));
    expect.soft(bad, `${what} in ${theme}`).toEqual([]);
    // Every screen in High Contrast goes in the report, for a look (A11Y-002)
    if (theme === 'contrast')
      await test
        .info()
        .attach(`${what}, High Contrast`, { body: await page.screenshot(), contentType: 'image/png' });
  }
  await page.evaluate((t) => (document.documentElement.dataset.theme = t), THEMES[0]);
}
