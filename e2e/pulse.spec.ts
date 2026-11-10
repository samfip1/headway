// Metro Pulse: the heat (PULSE-002), load and stress (PULSE-003) and flows (PULSE-004) on the map, switched through
// the test hook so each layer can be shot alone; then the button, P, the panel, the weekly unlocks and the hints
// (PULSE-005), driven as a player would.
import type { Page } from '@playwright/test';
import { expect, newGame, openGame, openStress, record, scan, test } from './fixtures';

const THEMES = ['dusk', 'daylight', 'contrast'] as const;

/** Waits a little over the fade, then two frames, so the canvas shows the state just set. */
const settle = (page: Page) =>
  page.evaluate(
    () =>
      new Promise((done) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(done)), 300)),
  );

/** Keeps a copy of the map canvas's pixels under `name`. */
const snap = (page: Page, name: string) =>
  page.evaluate((name) => {
    const c = document.querySelector('canvas')!;
    const w = window as unknown as { shots?: Record<string, Uint8ClampedArray> };
    (w.shots ??= {})[name] = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
  }, name);

/** The share of the map's pixels that differ visibly between two snaps. */
const changed = (page: Page, a: string, b: string) =>
  page.evaluate(
    ([a, b]) => {
      const { shots } = window as unknown as { shots: Record<string, Uint8ClampedArray> };
      const [x, y] = [shots[a]!, shots[b]!];
      let n = 0;
      for (let i = 0; i < x.length; i += 4)
        if (Math.max(...[0, 1, 2].map((k) => Math.abs(x[i + k]! - y[i + k]!))) > 4) n++;
      return n / (x.length / 4);
    },
    [a, b] as const,
  );

const pulse = (page: Page, on: boolean, heat: boolean | null = null) =>
  page.evaluate(([on, heat]) => Object.assign(window.__hw!.view!.pulse, { on, heat }), [on, heat] as const);

test('the heat shows where passengers appear and fades away again; High Contrast waits to be asked', async ({
  page,
}, info) => {
  await page.goto('/?scenario=stress');
  await page.waitForFunction(() => window.__hw?.ready);
  await newGame(page);
  await page.waitForFunction(() => window.__hw?.game);
  // A few game seconds of demand at 4×, then hold the map still (paused, reduced motion) so only the heat changes it.
  // Pulse stays on throughout (its other layers draw too) and only the heat's own switch moves.
  await page.waitForFunction(() => window.__hw!.view!.pulse.sampler.samples > 20);
  await page.evaluate(() => {
    (window.__hw!.game as { pause(): void }).pause();
    document.documentElement.dataset.motion = 'reduce';
  });
  for (const theme of THEMES) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await pulse(page, true, false);
    await settle(page);
    await snap(page, 'off');
    await pulse(page, true);
    await settle(page);
    await snap(page, 'on');
    if (theme === 'contrast') {
      expect(await changed(page, 'off', 'on'), 'High Contrast, heat not asked for').toBe(0);
      await pulse(page, true, true);
      await settle(page);
      await snap(page, 'on');
    }
    expect(await changed(page, 'off', 'on'), theme).toBeGreaterThan(0.02);
    await page.screenshot({ path: info.outputPath(`heat-${theme}.png`) });
    await pulse(page, true, false);
    await settle(page);
    await snap(page, 'again');
    expect(await changed(page, 'off', 'again'), `${theme}, switched off`).toBe(0);
  }
});

test('the heat costs under 0.5 ms a frame', async ({ page }, info) => {
  test.skip(info.project.name !== 'chrome-desktop', 'measured once, in desktop Chrome');
  test.setTimeout(60_000);
  await openStress(page);
  await page.waitForFunction(() => window.__hw!.view!.pulse.sampler.samples > 10);
  const render = async () => {
    const f = await record(page, 3000);
    return f.reduce((sum, x) => sum + x[2], 0) / f.length;
  };
  const off = [await render()];
  await pulse(page, true);
  const on = await render();
  await pulse(page, false);
  off.push(await render());
  const cost = on - (off[0]! + off[1]!) / 2;
  console.log(`heat: render ${on.toFixed(3)} ms on, ${off.map((x) => x.toFixed(3)).join(' / ')} ms off`);
  await info.attach('heat-cost.json', {
    body: JSON.stringify({ on, off, cost }),
    contentType: 'application/json',
  });
  expect(cost).toBeLessThan(0.5);
});

test('load and stress on the network: the rings go on the stations the sampler ranks', async ({
  page,
}, info) => {
  await page.goto('/?scenario=stress');
  await page.waitForFunction(() => window.__hw?.ready);
  await newGame(page);
  await page.waitForFunction(() => window.__hw?.game);
  // The reference scenario never overcrowds; let its timers run until the sampler ranks three bottlenecks.
  await page.evaluate(
    () => ((window.__hw!.world!() as { rules: { overflow: string } }).rules.overflow = 'timer'),
  );
  await page.waitForFunction(() => window.__hw!.view!.pulse.sampler.stressed.every((id) => id >= 0), null, {
    timeout: 20_000,
  });
  await page.evaluate(() => {
    (window.__hw!.game as { pause(): void }).pause();
    document.documentElement.dataset.motion = 'reduce';
  });
  for (const theme of THEMES) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await pulse(page, false);
    await settle(page);
    await snap(page, 'off');
    await pulse(page, true, false); // the heat off, so the shots show this task's layers alone
    await settle(page);
    await snap(page, 'on');
    expect(await changed(page, 'off', 'on'), theme).toBeGreaterThan(0.01);
    await page.screenshot({ path: info.outputPath(`stress-${theme}.png`) });
    await pulse(page, false);
    await settle(page);
    await snap(page, 'again');
    expect(await changed(page, 'off', 'again'), `${theme}, switched off`).toBe(0);
  }
  // Where the ranked stations are on screen, to check the shots against
  const ranked = await page.evaluate(() => {
    const hw = window.__hw!;
    type S = { id: number; pos: { x: number; y: number } };
    const stations = (hw.world!() as { stations: S[] }).stations;
    return [...hw.view!.pulse.sampler.stressed].map((id) => {
      const s = stations.find((x) => x.id === id)!;
      return hw.camera!.worldToScreen(s.pos, { x: 0, y: 0 });
    });
  });
  await info.attach('ranked.json', { body: JSON.stringify(ranked), contentType: 'application/json' });
});

test('flow ribbons run along the busiest journeys, and hovering one names it', async ({ page }, info) => {
  await page.goto('/?scenario=stress');
  await page.waitForFunction(() => window.__hw?.ready);
  await newGame(page);
  await page.waitForFunction(() => window.__hw?.game);
  await page.waitForFunction(() => window.__hw!.view!.pulse.sampler.flows.every((k) => k >= 0), null, {
    timeout: 20_000,
  });
  // Paused, no new samples come, so the ranking holds while the ribbons are switched by hand.
  await page.evaluate(() => {
    (window.__hw!.game as { pause(): void }).pause();
    document.documentElement.dataset.motion = 'reduce';
  });
  const flows = (keep: boolean) =>
    page.evaluate((keep) => {
      const { sampler } = window.__hw!.view!.pulse;
      const w = window as unknown as { kept?: number[] };
      w.kept ??= [...sampler.flows];
      sampler.flows.set(keep ? w.kept : w.kept.map(() => -1));
    }, keep);
  for (const theme of THEMES) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await pulse(page, true, false);
    await flows(false);
    await settle(page);
    await snap(page, 'off');
    await flows(true);
    await settle(page);
    await snap(page, 'on');
    expect(await changed(page, 'off', 'on'), theme).toBeGreaterThan(0.002);
    await page.screenshot({ path: info.outputPath(`flows-${theme}.png`) });
  }
  // A mouse resting where a ribbon starts: the busiest flow's origin that sits clear of the HUD
  const at = await page.evaluate(() => {
    const hw = window.__hw!;
    type S = { id: number; pos: { x: number; y: number } };
    const stations = (hw.world!() as { stations: S[] }).stations;
    const box = document.querySelector('canvas')!.getBoundingClientRect();
    for (const key of hw.view!.pulse.sampler.flows) {
      const s = stations.find((x) => x.id === Math.floor(key / 9))!; // 9: NSYM
      const p = hw.camera!.worldToScreen(s.pos, { x: 0, y: 0 });
      if (p.x > 80 && p.x < box.width - 80 && p.y > 100 && p.y < box.height - 140)
        return { x: box.x + p.x, y: box.y + p.y };
    }
    return null;
  });
  expect(at).not.toBeNull();
  await page.mouse.move(at!.x, at!.y);
  await page.waitForFunction(() => !!window.__hw!.view!.pulse.label);
  const text = await page.evaluate(() => window.__hw!.view!.pulse.label!.text);
  expect(text).toMatch(/^.+ → [A-Z][a-z]+ · [\d.]+\/min$/);
  await settle(page);
  await page.screenshot({ path: info.outputPath('flows-hover.png') });
});

// ── PULSE-005: the toggle, the panel, the unlocks and the hints ──

const TICKS_PER_WEEK = 4200;
type G = { pause(): void; paused: boolean };

/** Jumps the paused game to the start of `week` and lets the HUD catch up. */
const toWeek = (page: Page, week: number) =>
  page.evaluate(
    ([week, perWeek]) => {
      const hw = window.__hw!;
      (hw.world!() as { tick: number }).tick = (week - 1) * perWeek + 1;
      hw.stepTicks!(1);
    },
    [week, TICKS_PER_WEEK] as const,
  );
const panel = (page: Page) => page.getByRole('region', { name: 'Pulse' });
const layer = (page: Page, name: string) => panel(page).getByRole('switch', { name });

test('P and the Pulse button show and hide Pulse and its panel, and the game keeps running', async ({
  page,
}) => {
  await openGame(page);
  const button = page.getByRole('button', { name: 'Pulse', exact: true });
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(panel(page)).toBeHidden();
  await page.keyboard.press('p');
  await expect(panel(page)).toBeVisible();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  expect(await page.evaluate(() => window.__hw!.view!.pulse.on)).toBe(true);
  expect(await page.evaluate(() => (window.__hw!.game as G).paused)).toBe(false);
  await scan(page, 'Pulse panel');
  // A click on one of its switches leaves focus there; P still closes it
  await layer(page, 'Line load').focus();
  await page.keyboard.press('p');
  await expect(panel(page)).toBeHidden();
  expect(await page.evaluate(() => window.__hw!.view!.pulse.on)).toBe(false);
  await button.click();
  await expect(panel(page)).toBeVisible();
  await panel(page).getByRole('button', { name: 'Close' }).click();
  await expect(panel(page)).toBeHidden();
  await expect(button).toHaveAttribute('aria-expanded', 'false');
});

test('layers open week by week: waiting first, line load in week 3, heat and flows in week 5', async ({
  page,
}) => {
  await openGame(page);
  await page.evaluate(() => (window.__hw!.game as G).pause());
  await page.keyboard.press('p');
  const shown = () =>
    page.evaluate(() => ({ ...window.__hw!.view!.pulse, sampler: undefined, label: undefined }));
  for (const name of ['Line load', 'Heat', 'Flows']) await expect(layer(page, name)).toBeDisabled();
  await expect(panel(page)).toContainText('From week 3');
  expect(await shown()).toMatchObject({ on: true, load: false, heat: false, flows: false });

  await toWeek(page, 3);
  await expect(layer(page, 'Line load')).toBeEnabled();
  await expect(layer(page, 'Line load')).toBeChecked();
  await expect(layer(page, 'Heat')).toBeDisabled();
  expect(await shown()).toMatchObject({ load: true, heat: false, flows: false });

  await toWeek(page, 5);
  for (const name of ['Line load', 'Heat', 'Flows']) await expect(layer(page, name)).toBeChecked();
  expect(await shown()).toMatchObject({ load: true, heat: null, flows: true }); // null: the theme decides
  await layer(page, 'Flows').click();
  expect(await shown()).toMatchObject({ flows: false });
  // The switches last the session: a restart keeps them
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('button', { name: 'Restart' }).click();
  await page.getByRole('dialog', { name: 'Restart?' }).getByRole('button', { name: 'Restart' }).click();
  await expect(panel(page)).toBeVisible();
  expect(await shown()).toMatchObject({ on: true, flows: false });
});

test('a station or line in the panel lists centres the map on it', async ({ page }) => {
  await page.goto('/?scenario=stress');
  await page.waitForFunction(() => window.__hw?.ready);
  await newGame(page);
  await page.waitForFunction(() => window.__hw?.game);
  await page.evaluate(
    () => ((window.__hw!.world!() as { rules: { overflow: string } }).rules.overflow = 'timer'),
  );
  await page.waitForFunction(() => window.__hw!.view!.pulse.sampler.stressed.every((id) => id >= 0), null, {
    timeout: 20_000,
  });
  await page.evaluate(() => (window.__hw!.game as G).pause());
  await page.getByRole('button', { name: 'Pulse', exact: true }).click();
  /** Centred, as far as the city's edge allows: centring on the point again changes nothing. */
  const offBy = (p: { x: number; y: number }) =>
    page.evaluate((p) => {
      const cam = window.__hw!.camera!;
      const before = { x: cam.x, y: cam.y };
      cam.centreOn(p);
      return Math.hypot(cam.x - before.x, cam.y - before.y);
    }, p);
  const station = await page.evaluate(() => {
    const hw = window.__hw!;
    const id = hw.view!.pulse.sampler.stressed[0];
    return (hw.world!() as { stations: { id: number; pos: { x: number; y: number } }[] }).stations.find(
      (s) => s.id === id,
    )!.pos;
  });
  const under = panel(page).getByRole('region', { name: 'Under pressure' });
  await under.getByRole('button').first().click();
  expect(await offBy(station)).toBeLessThan(1e-6);

  const busiest = panel(page).getByRole('region', { name: 'Busiest lines' });
  const name = await busiest.getByRole('button').first().innerText();
  const middle = await page.evaluate(
    (n) => {
      type W = {
        lines: { slot: number; stops: number[] }[];
        stations: { id: number; pos: { x: number; y: number } }[];
      };
      const w = window.__hw!.world!() as W;
      const line = w.lines.find((l) => l.slot === n - 1)!;
      const at = line.stops.map((id) => w.stations.find((s) => s.id === id)!.pos);
      const xs = at.map((p) => p.x);
      const ys = at.map((p) => p.y);
      return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    },
    Number(/Line (\d)/.exec(name)![1]),
  );
  await page.evaluate(() => window.__hw!.camera!.centreOn({ x: 0, y: 0 }));
  await busiest.getByRole('button').first().click();
  expect(await offBy(middle)).toBeLessThan(1e-6);
});

test.describe('hints', () => {
  test.use({ hints: true });

  test('Pulse is introduced once the first line is down, each unlock gets one hint, and Reset hints brings them back', async ({
    page,
  }) => {
    await page.addInitScript(() => history.replaceState(history.state, '', '/?seed=7'));
    await openGame(page);
    await page.evaluate(() => (window.__hw!.game as G).pause());
    const hint = page.locator('[data-hud] [role="status"]:not([data-toast] *)'); // not the toasts (UI-020)
    await expect(hint).toBeHidden();
    await page.evaluate(() => {
      const hw = window.__hw!;
      hw.stepTicks!(60);
      const [a, b] = (hw.world!() as { stations: { id: number }[] }).stations;
      hw.queue!({ t: 'line.create', stops: [a!.id, b!.id] });
      hw.stepTicks!(1);
    });
    await expect(hint).toContainText('Pulse shows where the network is struggling');
    await scan(page, 'Pulse hint');
    await hint.getByRole('button', { name: 'OK' }).click();
    await expect(hint).toBeHidden();

    await toWeek(page, 3);
    await expect(hint).toContainText('how full each line runs');
    await page.keyboard.press('p'); // opening Pulse counts as reading it
    await expect(hint).toBeHidden();
    await page.keyboard.press('p');
    await expect(hint).toBeHidden();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('hw.hints.v1')!))).toEqual({
      v: 1,
      seen: ['pulse', 'pulse.load'],
    });

    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('tab', { name: 'Gameplay' }).click();
    await page.getByRole('button', { name: 'Reset hints' }).click();
    await expect(page.getByText('Hints will show again.')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('hw.hints.v1'))).toBeNull();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(hint).toContainText('Pulse shows where the network is struggling');
  });
});
