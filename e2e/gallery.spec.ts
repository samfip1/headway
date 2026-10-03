// Design-system primitives in the dev gallery (UI-003 onward): keyboard operation and label association.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

async function openGallery(page: Page) {
  await page.goto('/?dev=ui');
  await expect(page.getByRole('heading', { name: 'Gallery' })).toBeVisible();
}

test.describe('form controls', () => {
  test.beforeEach(({ page }) => openGallery(page));

  test('slider: arrows step by 1, PageUp/PageDown by 10', async ({ page }) => {
    const slider = page.getByLabel('Passenger rate');
    await expect(slider).toHaveValue('100');
    await slider.focus();
    await page.keyboard.press('ArrowRight');
    await expect(slider).toHaveValue('101');
    await page.keyboard.press('PageUp');
    await expect(slider).toHaveValue('111');
    await page.keyboard.press('PageDown');
    await page.keyboard.press('PageDown');
    await page.keyboard.press('ArrowLeft');
    await expect(slider).toHaveValue('90');
    await expect(page.locator('output', { hasText: '90 %' })).toBeVisible();
  });

  test('switch: Space toggles it', async ({ page }) => {
    const music = page.getByRole('switch', { name: 'Music' });
    await expect(music).toBeChecked();
    await music.focus();
    await page.keyboard.press('Space');
    await expect(music).not.toBeChecked();
    await expect(page.getByLabel('Station names')).toHaveAccessibleDescription('Shown at zoom 1 and closer.');
  });

  test('segmented control: arrow keys move the choice', async ({ page }) => {
    const group = page.getByRole('group', { name: 'Theme' });
    await group.getByRole('radio', { name: 'Dusk' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(group.getByRole('radio', { name: 'Daylight' })).toBeChecked();
    await page.keyboard.press('ArrowRight');
    await expect(group.getByRole('radio', { name: 'High contrast' })).toBeChecked();
    await expect(group.getByRole('radio', { name: 'High contrast' })).toBeFocused();
  });

  test('select: labelled, and typing picks an option', async ({ page }) => {
    const city = page.getByLabel('City', { exact: true });
    await expect(city).toHaveValue('verrow');
    await city.focus();
    await page.keyboard.type('Port');
    await expect(city).toHaveValue('port-calla');
  });

  test('invalid and disabled states are exposed', async ({ page }) => {
    await expect(page.getByLabel('Week length')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('Week length')).toHaveAccessibleDescription(
      'Shorter than one day. In days.',
    );
    await expect(page.getByLabel('Seed', { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('switch', { name: 'Cloud saves' })).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('Volume (disabled)')).toBeDisabled();
    await expect(page.getByRole('switch', { name: 'Haptics (disabled)' })).toBeDisabled();
    await expect(page.getByLabel('Language (disabled)')).toBeDisabled();
    await expect(page.getByRole('radio', { name: 'Zen' })).toBeDisabled();
    await expect(
      page.getByRole('group', { name: 'Speed (disabled)' }).getByRole('radio', { name: '2×' }),
    ).toBeDisabled();
  });
});

test.describe('overlays', () => {
  test.beforeEach(({ page }) => openGallery(page));

  test('a tooltip appears on keyboard focus and describes its button', async ({ page }) => {
    const pause = page.getByRole('button', { name: 'Pause' });
    await expect(pause).toHaveAccessibleDescription(/Pause the clock/);
    const tip = page.getByRole('tooltip', { name: /Pause the clock/ });
    await expect(tip).toBeHidden();
    await page.getByRole('link', { name: 'Tooltips and popovers' }).focus();
    await page.keyboard.press('Tab');
    await expect(pause).toBeFocused();
    await expect(tip).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tip).toBeHidden();
    await page.waitForTimeout(500); // longer than the 400 ms delay: Esc must not leave a show pending
    await expect(tip).toBeHidden();
  });

  test('a popover opens on click, takes focus, and light-dismisses', async ({ page }) => {
    const trigger = page.getByRole('button', { name: 'Line options' });
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await trigger.click();
    const panel = page.getByRole('dialog', { name: 'Line options' });
    await expect(panel).toBeVisible();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(panel.getByRole('button', { name: 'Rename' })).toBeFocused();
    await page.mouse.click(5, 5);
    await expect(panel).toBeHidden();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  test('nothing leaves a 360 px screen', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const edge = page.getByRole('button', { name: 'Edge' });
    await edge.scrollIntoViewIfNeeded();
    await edge.click();
    const box = (await page.getByRole('dialog', { name: 'Near the edge' }).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scrollWidth).toBeLessThanOrEqual(360);
  });

  test('a locked card stays focusable but ignores clicks', async ({ page }) => {
    const locked = page.getByRole('button', { name: /Locked city/ });
    await expect(locked).toHaveAttribute('aria-disabled', 'true');
    await locked.click({ force: true });
    await expect(locked).toHaveAttribute('aria-pressed', 'false');
    await page.getByRole('button', { name: /Port Calla/ }).click();
    await expect(page.getByRole('button', { name: /Port Calla/ })).toHaveAttribute('aria-pressed', 'true');
  });
});

test.describe('gallery', () => {
  test.beforeEach(({ page }) => openGallery(page));

  test('the theme switcher and reduced-motion toggle set the page attributes', async ({ page }) => {
    const html = page.locator('html');
    const themes = page.getByRole('group', { name: 'Theme' });
    await themes.getByText('Daylight').click();
    await expect(html).toHaveAttribute('data-theme', 'daylight');
    await themes.getByText('High contrast').click();
    await expect(html).toHaveAttribute('data-theme', 'contrast');
    await page.getByText('Reduced motion').click();
    await expect(html).toHaveAttribute('data-motion', 'reduce');
    await page.getByText('Reduced motion').click();
    await expect(html).not.toHaveAttribute('data-motion', 'reduce');
  });

  test('every section has an anchor link', async ({ page }) => {
    const links = page.getByRole('navigation', { name: 'Sections' }).getByRole('link');
    const n = await links.count();
    expect(n).toBeGreaterThanOrEqual(11);
    for (let i = 0; i < n; i++) {
      const id = (await links.nth(i).getAttribute('href'))!.slice(1);
      await expect(page.locator(`section#${id}`)).toHaveCount(1);
    }
  });

  test('screenshot in each theme', async ({ page }, info) => {
    test.skip(info.project.name !== 'chrome-desktop', 'one browser is enough until TEST-006 adds baselines');
    for (const theme of ['dusk', 'daylight', 'contrast']) {
      await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
      await info.attach(`gallery-${theme}`, {
        body: await page.screenshot({ fullPage: true }),
        contentType: 'image/png',
      });
    }
  });
});

test.describe('dialog and sheet keyboard behaviour (UI-002, D-52)', () => {
  test.beforeEach(({ page }) => openGallery(page));

  test('opens with Enter, keeps Tab inside, closes on Esc, returns focus', async ({ page }) => {
    const trigger = page.getByRole('button', { name: 'Open dialog', exact: true });
    await trigger.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Restart this city?' });
    await expect(dialog).toBeVisible();
    // A native modal lets Tab out to the browser's own UI (focus on <body>) before wrapping round, but never onto
    // the page behind.
    let inside = 0;
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      const where = await dialog.evaluate((d) =>
        d.contains(document.activeElement)
          ? 'inside'
          : document.activeElement === document.body
            ? 'browser'
            : 'page',
      );
      expect(where).not.toBe('page');
      if (where === 'inside') inside++;
    }
    expect(inside).toBeGreaterThanOrEqual(6);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test('a backdrop click closes it; the page behind stays inert', async ({ page }) => {
    await page.getByRole('button', { name: 'Open dialog', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Restart this city?' });
    await expect(dialog).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(dialog).toBeHidden();
  });

  test('a non-dismissible dialog ignores Esc, the backdrop and the page behind', async ({ page }) => {
    const behind = page.getByRole('button', { name: 'Open dialog', exact: true });
    const box = (await behind.boundingBox())!;
    await page.getByRole('button', { name: 'Open non-dismissible dialog' }).click();
    const dialog = page.getByRole('dialog', { name: 'Week 3 is over' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); // lands on the backdrop
    await expect(dialog).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Restart this city?' })).toBeHidden();
    await dialog.getByRole('button', { name: 'Continue' }).click();
    await expect(dialog).toBeHidden();
  });

  test('the sheet docks right on wide screens and at the bottom on phones', async ({ page }) => {
    const vp = page.viewportSize()!;
    await page.getByRole('button', { name: 'Open sheet' }).click();
    const sheet = page.getByRole('dialog', { name: 'Pulse' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Close' })).toBeFocused();
    // Polled: the entrance animation (1 ms under reduced motion) may still be running on the first read.
    const edge = async () => {
      const b = (await sheet.boundingBox())!;
      return Math.round(vp.width >= 768 ? b.x + b.width : b.y + b.height);
    };
    await expect.poll(edge).toBe(vp.width >= 768 ? vp.width : vp.height);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
  });
});
