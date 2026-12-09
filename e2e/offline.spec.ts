// Installable offline app (RELEASE-005)
import type { World } from '../src/sim/types';
import { expect, newGame, openMenu, test } from './fixtures';

test.describe('with the worker', () => {
  test.use({ serviceWorkers: 'allow' });

  test('is installable in Chrome', async ({ playwright, baseURL }, info) => {
    test.skip(info.project.name !== 'chrome-desktop', 'the same Chrome either way: a profile has no device');
    // A real profile: Chrome won't install from the incognito-like contexts tests get, and stops checking there
    const ctx = await playwright.chromium.launchPersistentContext(info.outputPath('profile'), {
      channel: 'chrome',
    });
    const page = await ctx.newPage();
    await page.goto(baseURL!);
    await page.evaluate(() => navigator.serviceWorker.ready);
    const cdp = await ctx.newCDPSession(page);
    expect((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors).toEqual([]);
    await ctx.close();
  });

  test('plays offline after the first visit', async ({ page, context }) => {
    await openMenu(page);
    await page.evaluate(() => navigator.serviceWorker.ready); // active once every file of the build is cached
    await context.setOffline(true);
    await page.reload();
    await page.waitForFunction(() => window.__hw?.ready);
    await newGame(page);
    await page.waitForFunction(() => ((window.__hw?.world?.() as World | undefined)?.tick ?? 0) > 60); // the sim runs
    await expect(page.getByRole('application', { name: 'Metro map' })).toBeVisible();
  });
});

test('a newer build is offered from the menu only', async ({ page }) => {
  await page.route('/sw-manifest.json', (r) => r.fulfill({ json: ['/assets/index-newer.js'] }));
  await openMenu(page);
  await expect(page.getByText('New version ready')).toBeVisible();
  await newGame(page);
  await expect(page.getByRole('application', { name: 'Metro map' })).toBeVisible();
  await expect(page.getByText('New version ready')).toBeHidden();
});
