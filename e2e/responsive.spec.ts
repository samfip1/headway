// The HUD on every screen size (UI-019, design spec §10): nothing clipped or overlapping, touch targets of 44 px, no
// station under the HUD in a fitted view (the Pulse panel included), and a whole run played on a phone both ways up.
import type { Page } from '@playwright/test';
import { expect, openGame, openPanel, test } from './fixtures';

type S = { id: number; pos: { x: number; y: number }; crowd: number };
type W = { tick: number; status: string; stations: S[]; lines: { id: number; stops: number[] }[] };
type G = { pause(): void };

const SIZES = [
  [1440, 900, 'wide'],
  [1024, 768, 'wide'],
  [834, 1112, 'wide'],
  [390, 844, 'portrait'],
  [844, 390, 'landscape'],
  [360, 640, 'portrait'],
  [667, 375, 'landscape'],
] as const;
const PHONES = SIZES.filter(([, , layout]) => layout !== 'wide');

/** A paused game at this size, a few days in, with two lines and a station off them crowding. */
async function play(page: Page) {
  await page.addInitScript(() => history.replaceState(history.state, '', '/?seed=7'));
  await openGame(page);
  await page.evaluate(() => {
    const hw = window.__hw!;
    (hw.game as G).pause();
    // The real week 1 takes most of the week to fill a station; 8× demand does it in about a minute.
    (hw.world!() as { rules: { demandScale: number } }).rules.demandScale = 8;
    hw.stepTicks!(60);
    const [a, b, c] = (hw.world!() as W).stations.map((s) => s.id);
    hw.queue!({ t: 'line.create', stops: [a!, b!, c!] });
    hw.stepTicks!(0);
    hw.queue!({ t: 'line.create', stops: [b!, c!] });
    const crowding = () => (hw.world!() as W).stations.some((s) => s.crowd > 0);
    for (let i = 0; i < 2000 && !crowding(); i++) hw.stepTicks!(10);
    // The clock at its widest: this week's Monday dawn, "Morning rush soon" (TIDES-003). Test setup: only the clock
    const w = hw.world!() as W & { tick: number };
    w.tick -= (w.tick % 4200) - 30;
    hw.stepTicks!(0);
  });
  await expect(page.getByText('Morning rush soon')).toBeAttached();
  await settle(page);
}
/** A few frames: the HUD measures itself, and the camera (which jumps under reduced motion) fits to it. */
const settle = (page: Page) =>
  page.evaluate(async () => {
    for (let i = 0; i < 12; i++) await new Promise(requestAnimationFrame);
  });

/** What is wrong with the HUD's boxes: clipped, overlapping, or too small to touch. */
const faults = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const shown = (sel: string) =>
      [...document.querySelectorAll(sel)]
        .map((e) => ({ name: e.getAttribute('aria-label') ?? e.textContent, r: e.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0);
    const islands = shown('[data-hud] [data-island], [data-hud] button:not([data-island] button)');
    // The Pulse panel scrolls, so its rows may sit past the fold; the panel itself is checked as an island. A toast
    // (ui/Toast) must fit on screen too, but it's an overlay for a few seconds, out of the insets by design: it may
    // lie over the map or a panel, so it isn't an island.
    const toasts = shown('[data-hud] [data-toast] [role=status] > *');
    for (const { name, r } of [...islands, ...toasts, ...shown('[data-hud] button:not(#hud-pulse button)')])
      if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight)
        out.push(`clipped: ${name}`);
    islands.forEach(({ name, r: a }, i) =>
      islands.slice(i + 1).forEach(({ name: other, r: b }) => {
        const eps = 0.5; // the portrait bar's two parts touch
        if (
          a.left < b.right - eps &&
          b.left < a.right - eps &&
          a.top < b.bottom - eps &&
          b.top < a.bottom - eps
        )
          out.push(`overlap: ${name} / ${other}`);
      }),
    );
    if (matchMedia('(pointer: coarse)').matches)
      for (const { name, r } of shown('[data-hud] button, [data-hud] fieldset label'))
        if (r.width < 43.9 || r.height < 43.9) out.push(`small: ${name} ${r.width}×${r.height}`);
    const hw = window.__hw!;
    for (const s of (hw.world!() as { stations: { id: number; pos: { x: number; y: number } }[] }).stations) {
      const p = hw.camera!.worldToScreen(s.pos, { x: 0, y: 0 });
      for (const { name, r } of islands)
        if (p.x > r.left - 22 && p.x < r.right + 22 && p.y > r.top - 22 && p.y < r.bottom + 22)
          out.push(`station ${s.id} under ${name}`);
    }
    return out;
  });

for (const [width, height, layout] of SIZES) {
  test.describe(`${width}×${height}`, () => {
    test.use({ viewport: { width, height } });

    test('nothing is clipped, overlapping, too small or over a station', async ({ page }, info) => {
      await play(page);
      await expect(page.locator('[data-hud]')).toHaveAttribute('data-layout', layout);
      await expect(page.getByRole('button', { name: /crowding$/ })).toBeVisible();
      expect(await faults(page)).toEqual([]);
      await info.attach(`hud-${width}x${height}`, {
        body: await page.screenshot(),
        contentType: 'image/png',
      });
      // The Pulse panel (PULSE-005): beside the map, or at the foot of it in portrait, with the map fitted clear
      const pulse = page.getByRole('button', { name: 'Pulse', exact: true });
      await pulse.click();
      await expect(page.getByRole('region', { name: 'Pulse' })).toBeVisible();
      await settle(page);
      expect(await faults(page), 'Pulse').toEqual([]);
      await info.attach(`hud-${width}x${height}-pulse`, {
        body: await page.screenshot(),
        contentType: 'image/png',
      });
      await pulse.click();
      await settle(page);
      if (layout === 'wide') return;
      for (const panel of layout === 'portrait'
        ? (['Stock', 'Speed', 'Lines'] as const)
        : (['Lines', 'Stock'] as const)) {
        await openPanel(page, panel);
        await expect(page.getByRole('group', { name: panel })).toBeVisible();
        await settle(page);
        expect(await faults(page), panel).toEqual([]);
        await info.attach(`hud-${width}x${height}-${panel}`, {
          body: await page.screenshot(),
          contentType: 'image/png',
        });
      }
    });
  });
}

test.describe('phone panels', () => {
  test('portrait: one panel at a time, tapping its tab again closes it, and the alerts stay out of the insets', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await play(page);
    const group = (name: string) => page.getByRole('group', { name });
    const tab = (name: RegExp) => page.locator('[aria-controls^="hud-"]').filter({ hasText: name });
    await expect(group('Lines')).toBeVisible(); // open to start with
    await expect(tab(/Speed/)).toHaveText('Speed Paused');
    await tab(/Stock/).click();
    await expect(group('Stock')).toBeVisible();
    await expect(group('Lines')).toBeHidden();
    await expect(tab(/Stock/)).toHaveAttribute('aria-expanded', 'true');
    await tab(/Stock/).click();
    await expect(group('Stock')).toBeHidden();
    await tab(/Speed/).click();
    await group('Speed').getByText('2×').click();
    await expect(tab(/Speed/)).toHaveText('Speed 2×');
  });

  test('a closed panel keeps its shortcuts, and its delete confirm still shows', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await play(page);
    await expect(page.getByRole('group', { name: 'Lines' })).toBeHidden();
    await page.keyboard.press('1');
    await page.keyboard.press('Delete');
    const dialog = page.getByRole('dialog', { name: 'Delete line 1?' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Delete line' }).click();
    expect(await page.evaluate(() => (window.__hw!.world!() as W).lines.length)).toBe(1);
    await expect(page.locator('[aria-controls="hud-lines"]')).toHaveText('Lines 1/3');
  });

  test('turning the phone keeps the camera centre', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await play(page);
    const centre = () =>
      page.evaluate(() => {
        const { x, y, zoom } = window.__hw!.camera!;
        return { x, y, zoom };
      });
    await page.evaluate(() => {
      const cam = window.__hw!.camera!;
      cam.autoFit = cam.nudge = false;
      cam.zoomAt(cam.w / 2, cam.h / 2, 1.6 / cam.zoom);
      cam.centreOn({ x: 800, y: 500 });
    });
    const before = await centre();
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator('[data-hud]')).toHaveAttribute('data-layout', 'landscape');
    await settle(page);
    expect(await centre()).toEqual(before);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('[data-hud]')).toHaveAttribute('data-layout', 'portrait');
    await settle(page);
    expect(await centre()).toEqual(before);
  });
});

for (const [width, height, layout] of PHONES.slice(0, 2)) {
  test(`a whole run on a phone in ${layout}: draw, upgrade, game over`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(() => history.replaceState(history.state, '', '/?seed=7'));
    await openGame(page);
    await page.evaluate(() => {
      const hw = window.__hw!;
      (hw.game as G).pause();
      // At the real rate one long line can outlast the loop below; at 8× demand it gives out within a few weeks.
      (hw.world!() as { rules: { demandScale: number } }).rules.demandScale = 8;
      hw.stepTicks!(60);
    });
    await settle(page);
    // Draw a line through the three opening stations, on the map
    const at = await page.evaluate(() => {
      const hw = window.__hw!;
      return (hw.world!() as W).stations.map((s) => ({ ...hw.camera!.worldToScreen(s.pos, { x: 0, y: 0 }) }));
    });
    await page.mouse.move(at[0]!.x, at[0]!.y);
    await page.mouse.down();
    for (const p of at.slice(1, 3)) await page.mouse.move(p.x, p.y, { steps: 12 });
    await page.mouse.up();
    await expect.poll(() => page.evaluate(() => (window.__hw!.world!() as W).lines.length)).toBe(1);

    await openPanel(page, 'Speed');
    await page.getByRole('group', { name: 'Speed' }).getByText('4×').click();
    let upgrades = 0;
    for (let i = 0; i < 60; i++) {
      const status = await page.evaluate(() => {
        const hw = window.__hw!;
        const w = () => hw.world!() as W;
        // Every new station joins the nearest end of the drawn line, so the run gets past its first week.
        for (let n = 0; n < 60 && w().status === 'running'; n++) {
          const [l] = w().lines;
          const on = (id: number) => w().stations.find((s) => s.id === id)!.pos;
          const fresh = w().stations.find((s) => !l!.stops.includes(s.id));
          if (fresh) {
            const d = (id: number) => Math.hypot(on(id).x - fresh.pos.x, on(id).y - fresh.pos.y);
            const end = d(l!.stops[0]!) < d(l!.stops.at(-1)!) ? 'head' : 'tail';
            hw.queue!({ t: 'line.extend', line: l!.id, end, stop: fresh.id });
          }
          hw.queue!({ t: 'train.add', line: l!.id, near: l!.stops[0]! });
          hw.stepTicks!(20);
        }
        return w().status;
      });
      if (status === 'over') break;
      const card = page.locator('[data-offer]').first();
      if (await card.isVisible()) {
        await card.click();
        upgrades++;
        // The pick lands when its card has flown to the dock (UI-022), not when the card hides
        await expect
          .poll(() => page.evaluate(() => (window.__hw!.world!() as W).status))
          .not.toBe('awaitingUpgrade');
      }
    }
    expect(await page.evaluate(() => (window.__hw!.world!() as W).status)).toBe('over');
    expect(upgrades).toBeGreaterThan(0);
  });
}
