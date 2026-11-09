// The accessibility baseline (A11Y-001): axe on every screen and dialog, in all three themes. A serious or critical
// violation fails, and a screenshot of each in High Contrast goes in the report (A11Y-002). The canvas's live summary,
// and the line-patterns switch reaching the renderer.
import type { Locator, Page } from '@playwright/test';
import { expect, finishGame, openGame, openMenu, openPanel, scan, test } from './fixtures';

type W = { status: string; stations: { id: number }[]; rules: { overflow: string } };

test('main menu', async ({ page }) => {
  await openMenu(page);
  await scan(page, 'main menu');
});

test('city select', async ({ page }) => {
  await openMenu(page);
  await page.getByRole('button', { name: 'New game' }).click();
  await expect(page.getByRole('button', { name: 'Start Verrow' })).toBeVisible();
  await scan(page, 'city select');
});

test('stats, empty and with records', async ({ page }) => {
  await openMenu(page);
  await page.getByRole('button', { name: 'Stats' }).click();
  await expect(page.getByRole('heading', { name: 'No games yet' })).toBeVisible();
  await scan(page, 'stats, empty');
  await page.evaluate(() =>
    localStorage.setItem(
      'hw.records.v1',
      JSON.stringify({
        v: 1,
        best: { 'verrow/classic': 812 },
        played: 4,
        delivered: 2210,
        longestWeeks: 6.3,
        unlocked: [],
      }),
    ),
  );
  await page.reload();
  await expect(page.getByText('Games played')).toBeVisible();
  await scan(page, 'stats');
});

test('achievements, with one earned and progress on others', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('hw.achievements.v1', JSON.stringify({ v: 1, got: { 'loop-line': 1 } }));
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
  await scan(page, 'achievements');
});

test('daily dispatch, unplayed and with a streak', async ({ page }) => {
  await openMenu(page);
  await page.getByRole('button', { name: /^Daily Dispatch/ }).click();
  await expect(page.getByText('No streak yet')).toBeVisible();
  await scan(page, 'daily, unplayed');
  await page.evaluate(async () => {
    const best = { won: true, progress: 1, score: 350, label: '350 / 350 delivered' };
    for (const ago of [0, 1]) {
      const key = new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
      await window.__hw!.idb.put('challenges', { v: 1, attempts: 1, best }, key);
    }
  });
  await page.reload();
  await expect(page.getByText('2 days in a row')).toBeVisible();
  await scan(page, 'daily, played');
});

test('replays, empty and with one, and the delete confirm', async ({ page }) => {
  await openMenu(page);
  await page.getByRole('button', { name: 'Replays' }).click();
  await expect(page.getByRole('heading', { name: 'No replays yet' })).toBeVisible();
  await scan(page, 'replays, empty');
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'New game' }).click();
  await page.getByRole('button', { name: 'Start Verrow' }).click();
  await page.waitForFunction(() => window.__hw?.game);
  await page.evaluate(() => {
    const hw = window.__hw!;
    const w = () => hw.world!() as W;
    for (let i = 0; i < 400 && w().status !== 'over'; i++) {
      if (w().status === 'awaitingUpgrade') hw.queue!({ t: 'upgrade.choose', pick: 0 });
      hw.stepTicks!(150);
    }
  });
  await page
    .getByRole('dialog', { name: /couldn't cope\.$/ })
    .getByRole('button', { name: 'Menu' })
    .click();
  await page.getByRole('button', { name: 'Replays' }).click();
  await page.getByRole('button', { name: 'Star' }).click();
  await scan(page, 'replays');
  await page.getByRole('button', { name: /^Delete/ }).click();
  await expect(page.getByRole('dialog', { name: 'Delete this replay?' })).toBeVisible();
  await scan(page, 'replay delete confirm');
});

test('replay viewer, its markers and Breakdown, and with Pulse open', async ({ page }) => {
  await openMenu(page);
  await finishGame(page);
  await page.getByRole('button', { name: 'Replays' }).click();
  await page.getByRole('button', { name: /^Watch / }).click();
  await page.waitForFunction(() => window.__hw?.game);
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('toolbar', { name: 'Events' }).getByRole('button').first().focus(); // and its tooltip
  await scan(page, 'replay viewer');
  await page.getByRole('button', { name: 'Breakdown' }).click();
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('region', { name: 'Breakdown' })).toBeVisible();
  await scan(page, 'replay viewer, Breakdown');
  await page.keyboard.press('p');
  await expect(page.getByRole('region', { name: 'Pulse' })).toBeVisible();
  await scan(page, 'replay viewer with Pulse');
});

test('settings, every tab', async ({ page }) => {
  await openMenu(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true });
  for (const tab of ['Sound', 'Motion', 'Display', 'Accessibility', 'Gameplay']) {
    await dialog.getByRole('tab', { name: tab }).click();
    await scan(page, `settings › ${tab}`);
  }
});

test('game, pause, the shortcut sheet and the network summary', async ({ page }) => {
  await openGame(page);
  await scan(page, 'game');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Paused' })).toBeVisible();
  await scan(page, 'pause');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Paused' })).toBeHidden();
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await scan(page, 'shortcut sheet');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeHidden();
  await page.evaluate(() => {
    const hw = window.__hw!;
    hw.stepTicks!(5);
    const ids = (hw.world!() as W).stations.map((s) => s.id);
    hw.queue!({ t: 'line.create', stops: ids.slice(0, 2) });
  });
  await page.keyboard.press('n');
  await expect(page.getByRole('dialog', { name: 'Network summary' })).toBeVisible();
  await scan(page, 'network summary');
});

test('Zen, with the station tool open', async ({ page }) => {
  await openMenu(page);
  await page.getByRole('button', { name: 'New game' }).click();
  await page.getByLabel('Mode').selectOption('zen');
  await scan(page, 'city select, Zen');
  await page.getByRole('button', { name: 'Start Verrow' }).click();
  await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeVisible();
  await openPanel(page, 'Zen');
  await page.getByRole('radio', { name: 'Add', exact: true }).check({ force: true });
  await scan(page, 'Zen');
});

test('weekly upgrade', async ({ page }) => {
  await openGame(page);
  await page.evaluate(() => {
    const hw = window.__hw!;
    (hw.world!() as W).rules.overflow = 'ignore'; // no lines are built, so nothing may overcrowd
    hw.stepTicks!(7 * 600);
  });
  await expect(page.getByRole('dialog', { name: 'Week 1 complete' })).toBeVisible();
  await scan(page, 'upgrade');
});

test('game over', async ({ page }) => {
  await openGame(page);
  await page.evaluate(() => {
    const hw = window.__hw!;
    const w = () => hw.world!() as W;
    for (let i = 0; i < 400 && w().status !== 'over'; i++) {
      if (w().status === 'awaitingUpgrade') hw.queue!({ t: 'upgrade.choose', pick: 0 });
      hw.stepTicks!(150);
    }
  });
  const panel = page.getByRole('dialog', { name: /couldn't cope\.$/ });
  await expect(panel).toBeVisible();
  await scan(page, 'game over');
  // Every section open (UI-021), then the chart as a table
  for (const s of ['Week by week', 'Lines', 'Stations']) await panel.getByText(s, { exact: true }).click();
  await scan(page, 'game over, analytics open');
  await panel.getByRole('button', { name: 'View as table' }).click();
  await scan(page, 'game over, the chart as a table');
});

/** Presses Tab until `target` has focus. */
async function tabTo(page: Page, target: Locator) {
  for (let i = 0; i < 12 && !(await target.evaluate((e) => e === document.activeElement)); i++)
    await page.keyboard.press('Tab');
  await expect(target).toBeFocused();
}

test('every flow off the canvas works by keyboard alone, and Line patterns reaches the map', async ({
  page,
}) => {
  await openMenu(page);
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('button', { name: 'New game' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /^Verrow/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__hw?.game);
  await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeVisible();

  await page.keyboard.press('Escape');
  const pause = page.getByRole('dialog', { name: 'Paused' });
  await expect(pause.getByRole('button', { name: 'Resume' })).toBeFocused();
  await tabTo(page, pause.getByRole('button', { name: 'Settings' }));
  await page.keyboard.press('Enter');
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
  await expect(settings.getByRole('tab', { name: 'Sound' })).toBeFocused();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await expect(settings.getByRole('tab', { name: 'Accessibility' })).toBeFocused();
  const patterns = settings.getByRole('switch', { name: 'Line patterns' });
  await tabTo(page, patterns);
  await page.keyboard.press('Space');
  await expect(patterns).toBeChecked();
  expect(await page.evaluate(() => (window.__hw!.view as { patterns?: boolean }).patterns)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(pause.getByRole('button', { name: 'Settings' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(pause).toBeHidden();

  await page.evaluate(() => {
    const hw = window.__hw!;
    const w = () => hw.world!() as W;
    for (let i = 0; i < 400 && w().status !== 'over'; i++) {
      if (w().status === 'awaitingUpgrade') hw.queue!({ t: 'upgrade.choose', pick: 0 });
      hw.stepTicks!(150);
    }
  });
  const over = page.getByRole('dialog', { name: /couldn't cope\.$/ });
  await expect(over.getByRole('button', { name: 'Play again' })).toBeFocused();
  await tabTo(page, over.getByRole('button', { name: 'Menu' }));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Linesmith' })).toBeVisible();
});

test('the map has a text summary of the network', async ({ page }) => {
  await page.addInitScript(() => history.replaceState(history.state, '', '/?seed=7'));
  await openGame(page);
  const map = page.locator('canvas[role="application"]');
  await expect(map).toHaveAttribute('aria-label', /^Metro map: 3 stations, 0 lines$/);
  await page.evaluate(() => {
    const hw = window.__hw!;
    hw.queue!({ t: 'line.create', stops: (hw.world!() as W).stations.map((s) => s.id) });
    hw.stepTicks!(1);
  });
  await expect(map).toHaveAttribute('aria-label', 'Metro map: 3 stations, 1 line', { timeout: 3000 });
});

// ── The audit (A11Y-005): what axe can't see. Each check stands in for a manual pass in the quality doc §4. ──

test('a toast, over the game in Larger UI', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('hw.settings.v1', JSON.stringify({ v: 1, largeUi: true })),
  );
  await openGame(page);
  await expect(page.locator('html')).toHaveAttribute('data-scale', 'large');
  await page.evaluate(() => {
    // Test setup: a toast goes after 3 s, sooner than a scan in three themes, so its timer waits a minute. (A held
    // clock would hold axe's own timers too.)
    const later = window.setTimeout;
    window.setTimeout = ((f: TimerHandler, ms?: number, ...rest: unknown[]) =>
      later(f, ms === 3000 ? 60_000 : ms, ...rest)) as typeof setTimeout;
    dispatchEvent(new CustomEvent('hw:toast', { detail: 'Achievement: First Commute' }));
  });
  await expect(page.locator('[data-toast]').getByText('Achievement: First Commute')).toBeVisible();
  await scan(page, 'toast, Larger UI');
});

/** From the menu to the end of a run, with the game-over panel open. */
async function overNow(page: Page) {
  await openGame(page);
  await page.evaluate(() => {
    const hw = window.__hw!;
    const w = () => hw.world!() as W;
    for (let i = 0; i < 400 && w().status !== 'over'; i++) {
      if (w().status === 'awaitingUpgrade') hw.queue!({ t: 'upgrade.choose', pick: 0 });
      hw.stepTicks!(150);
    }
  });
  await expect(page.getByRole('dialog', { name: /couldn't cope\.$/ })).toBeVisible();
}

const fromMenu = (button: string, ready: (p: Page) => Locator) => async (page: Page) => {
  await openMenu(page);
  await page.getByRole('button', { name: button }).click();
  await expect(ready(page)).toBeVisible();
};

/** Every screen and dialog a player reaches off the map, and how to get there from a fresh page. */
const SCREENS: [string, (page: Page) => Promise<void>][] = [
  ['main menu', openMenu],
  ['city select', fromMenu('New game', (p) => p.getByRole('button', { name: 'Start Verrow' }))],
  ['stats', fromMenu('Stats', (p) => p.getByRole('heading', { name: 'No games yet' }))],
  ['achievements', fromMenu('Achievements', (p) => p.getByText(/of 15 earned/))],
  ['daily', fromMenu('Daily Dispatch', (p) => p.getByText('No streak yet'))],
  ['replays', fromMenu('Replays', (p) => p.getByRole('heading', { name: 'No replays yet' }))],
  ['settings', fromMenu('Settings', (p) => p.getByRole('dialog', { name: 'Settings', exact: true }))],
  [
    'game',
    async (page) => {
      await openGame(page);
      await page.evaluate(() => (window.__hw!.game as { pause(): void }).pause());
    },
  ],
  [
    'pause',
    async (page) => {
      await openGame(page);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'Paused' })).toBeVisible();
    },
  ],
  [
    'upgrade',
    async (page) => {
      await openGame(page);
      await page.evaluate(() => {
        const hw = window.__hw!;
        (hw.world!() as W).rules.overflow = 'ignore';
        hw.stepTicks!(7 * 600);
      });
      await expect(page.getByRole('dialog', { name: 'Week 1 complete' })).toBeVisible();
    },
  ],
  ['game over', overNow],
];

/** Each Settings tab in turn, for checks that only see the open tab. */
async function eachSettingsTab(page: Page, check: (what: string) => Promise<void>) {
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true });
  for (const tab of ['Sound', 'Motion', 'Display', 'Accessibility', 'Gameplay']) {
    await dialog.getByRole('tab', { name: tab }).click();
    await check(`settings › ${tab}`);
  }
}

/** Tabs once round every control on the page (or in the dialog on top) and checks each one shows its focus: the
 *  control looks different focused than not (WCAG 2.4.7), and nothing covers its middle (2.4.11). */
async function focusShows(page: Page, what: string) {
  await page.evaluate(() => {
    (window as { seen?: WeakSet<Element> }).seen = new WeakSet();
    (document.activeElement as HTMLElement | null)?.blur();
  });
  const bad: string[] = [];
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(() => {
      const seen = (window as { seen?: WeakSet<Element> }).seen!;
      const e = document.activeElement;
      if (!e || e === document.body) return null; // between the last control and the first
      if (seen.has(e)) return 'again';
      seen.add(e);
      // a visually hidden input (a radio, a switch) shows its focus on its label
      const shown = e.getBoundingClientRect().width < 8 ? (e.closest('label') ?? e.parentElement!) : e;
      const r = shown.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return {
        name: e.getAttribute('aria-label') ?? (e.textContent?.trim().slice(0, 40) || e.tagName),
        box: { x: r.x, y: r.y, width: r.width, height: r.height },
        covered: !hit || !shown.contains(hit),
      };
    });
    if (at === 'again') break;
    if (!at) continue;
    const vw = page.viewportSize()!;
    const x = Math.max(0, at.box.x - 6);
    const y = Math.max(0, at.box.y - 6);
    const clip = {
      x,
      y,
      width: Math.min(vw.width, at.box.x + at.box.width + 6) - x,
      height: Math.min(vw.height, at.box.y + at.box.height + 6) - y,
    };
    const shot = () => page.screenshot({ clip, animations: 'disabled', caret: 'hide' });
    const focused = await shot();
    // Chrome carries on from a blurred control on the next Tab
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    if (focused.equals(await shot())) bad.push(`${at.name}: no visible focus`);
    if (at.covered) bad.push(`${at.name}: covered while focused`);
  }
  expect.soft(bad, what).toEqual([]);
}

for (const [what, go] of SCREENS)
  test(`every control shows its focus: ${what}`, async ({ page }) => {
    await go(page);
    if (what === 'settings') await eachSettingsTab(page, (w) => focusShows(page, w));
    else await focusShows(page, what);
  });

/** Nothing scrolls sideways, and every control (in the dialog on top, if one is open) can be scrolled fully into
 *  view with nothing over it (WCAG 1.4.4, 1.4.10). */
async function fits(page: Page, what: string) {
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)));
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    const doc = document.documentElement;
    if (doc.scrollWidth > innerWidth) out.push(`the page scrolls sideways: ${doc.scrollWidth} px`);
    const top = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;
    const controls = top.querySelectorAll<HTMLElement>(
      'button, a[href], input, select, textarea, summary, [tabindex="0"]',
    );
    for (const e of controls) {
      if (!e.checkVisibility({ visibilityProperty: true })) continue;
      const shown = e.getBoundingClientRect().width < 8 ? (e.closest('label') ?? e.parentElement!) : e;
      shown.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      const r = shown.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      const name = e.getAttribute('aria-label') ?? (e.textContent?.trim().slice(0, 40) || e.tagName);
      if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1)
        out.push(`${name}: can't be scrolled fully into view`);
      else if (!hit || !shown.contains(hit)) out.push(`${name}: covered`);
    }
    return out;
  });
  expect.soft(bad, `${what} at 200 %`).toEqual([]);
  await test.info().attach(`${what} at 200 %`, { body: await page.screenshot(), contentType: 'image/png' });
}

test.describe('at 200 % zoom', () => {
  // A 1280 × 720 window at 200 % is 640 × 360 CSS px; phones have their own layouts and projects
  test.skip(({ isMobile }) => isMobile, 'the desktop browsers, zoomed');
  test.use({ viewport: { width: 640, height: 360 } });

  for (const [what, go] of SCREENS)
    test(`the menus and dialogs fit: ${what}`, async ({ page }) => {
      await go(page);
      if (what === 'settings') await eachSettingsTab(page, (w) => fits(page, w));
      else await fits(page, what);
    });
});

test.describe('reduced motion from the in-game setting alone', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('nothing moves for longer than a 120 ms fade, all the way through a run', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('hw.settings.v1', JSON.stringify({ v: 1, reduceMotion: 'on' }));
      const long: string[] = ((window as { long?: string[] }).long = []);
      const check = (a: Animation, what: string) => {
        const ms = Number(a.effect?.getComputedTiming().duration);
        if (ms > 120) long.push(`${what}: ${ms} ms`);
      };
      const name = (e: Element) => `${e.tagName.toLowerCase()}.${[...e.classList].slice(0, 3).join('.')}`;
      for (const type of ['animationstart', 'transitionstart'])
        addEventListener(
          type,
          (ev) => {
            const e = ev.target as Element;
            for (const a of e.getAnimations()) check(a, `${type} on ${name(e)}`);
          },
          true,
        );
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
        const a = animate.apply(this, args);
        check(a, `animate() on ${name(this)}`);
        return a;
      };
    });
    await openMenu(page);
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduce');
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'New game' }).click();
    await page.getByRole('button', { name: 'Start Verrow' }).click();
    await page.waitForFunction(() => window.__hw?.game);
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Paused' }).getByRole('button', { name: 'Resume' }).click();
    await page.evaluate(() => {
      const hw = window.__hw!;
      (hw.world!() as W).rules.overflow = 'ignore';
      hw.stepTicks!(7 * 600);
    });
    const offer = page.getByRole('dialog', { name: 'Week 1 complete' });
    await offer.locator('[data-offer]').first().click();
    await expect(offer).toBeHidden();
    await page.evaluate(() => ((window.__hw!.world!() as W).rules.overflow = 'timer'));
    await page.evaluate(() => {
      const hw = window.__hw!;
      const w = () => hw.world!() as W;
      for (let i = 0; i < 400 && w().status !== 'over'; i++) {
        if (w().status === 'awaitingUpgrade') hw.queue!({ t: 'upgrade.choose', pick: 0 });
        hw.stepTicks!(150);
      }
    });
    await expect(page.getByRole('dialog', { name: /couldn't cope\.$/ })).toBeVisible();
    await page.waitForTimeout(500); // the panel's reveals
    expect(await page.evaluate(() => (window as { long?: string[] }).long)).toEqual([]);
    expect(await page.evaluate(() => (window.__hw!.view as { motion?: string }).motion)).toBe('reduced'); // the canvas too
  });
});

test('a theme picked in Settings on the menu reaches the map behind it at once', async ({ page }) => {
  await openMenu(page);
  // A corner of the demo map, off the city: near black in Dusk, pale in Daylight
  const corner = () =>
    page.evaluate(() => {
      const [r, g, b] = document.querySelector('canvas')!.getContext('2d')!.getImageData(2, 2, 1, 1).data;
      return r! + g! + b!;
    });
  const dusk = await corner();
  await page.getByRole('button', { name: 'Settings' }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true });
  await dialog.getByRole('tab', { name: 'Display' }).click();
  await dialog.getByText('Daylight', { exact: true }).click();
  await page.keyboard.press('Escape');
  await expect.poll(corner).toBeGreaterThan(dusk + 300);
});
