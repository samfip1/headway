// The game screen scaffold (UI-007): entering and leaving leaks nothing, the map is full-bleed and the HUD keeps
// out of the safe areas.
import { expect, newGame, openGame, openMenu, test } from './fixtures';

test('entering and leaving the game five times leaks no canvas, listener or frame loop', async ({ page }) => {
  await openMenu(page);
  const live = () =>
    page.evaluate(() => ({ listeners: window.__hw!.listeners, frames: window.__hw!.frames }));
  const before = await live();
  for (let i = 0; i < 5; i++) {
    await newGame(page);
    await expect(page.getByText('0 delivered')).toBeVisible(); // the HUD reads the running game
    await expect(page.locator('canvas')).toHaveCount(1); // the menu's demo canvas is gone
    await page.getByRole('button', { name: 'Menu' }).click();
    await page.getByRole('button', { name: 'Quit to menu' }).click();
    await expect(page.getByRole('heading', { name: 'Linesmith' })).toBeVisible();
    await expect(page.getByRole('application', { name: 'Metro map' })).toHaveCount(0); // only the menu's hidden demo
  }
  await expect.poll(live).toEqual(before);
});

test('the HUD shows the clock and the score from the running game', async ({ page }) => {
  await openGame(page);
  await expect(page.getByText('Mon, Week 1')).toBeVisible();
  // A day is 600 ticks; step into the third. (Not into week 2: with no lines built, the city overcrowds first.)
  await page.evaluate(() => window.__hw!.stepTicks!(2 * 600 + 10));
  await expect(page.getByText('Wed, Week 1')).toBeVisible();
});

test('the map runs under notches and home bars, and the HUD stays inside the safe areas', async ({
  page,
}) => {
  const inset = { top: 47, right: 44, bottom: 34, left: 44 };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: inset });
  await openGame(page);
  await expect(page.getByText('0 delivered')).toBeVisible(); // the HUD mounts a commit after the game exists
  const vp = page.viewportSize()!;
  expect(await page.locator('canvas').boundingBox()).toEqual({
    x: 0,
    y: 0,
    width: vp.width,
    height: vp.height,
  });
  const boxes = await page
    .locator('[data-hud] :is([data-island], button)')
    // what is on screen: closed dialogs and popovers hold buttons too, with empty boxes
    .evaluateAll((els) =>
      els.map((e) => e.getBoundingClientRect().toJSON() as DOMRect).filter((r) => r.width > 0),
    );
  expect(boxes.length).toBeGreaterThanOrEqual(3);
  for (const b of boxes) {
    expect(b.left).toBeGreaterThanOrEqual(inset.left);
    expect(b.top).toBeGreaterThanOrEqual(inset.top);
    expect(b.right).toBeLessThanOrEqual(vp.width - inset.right);
    expect(b.bottom).toBeLessThanOrEqual(vp.height - inset.bottom);
  }
});
