// The replay library (REPLAY-006): finished games land in it and survive a reload; a starred replay outlives
// pruning; an exported file imports back and plays to its final hash.
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import type { ReplayFile } from '../src/features/replay/format';
import type { StoredReplay } from '../src/persist/replays';
import { expect, finishGame, openMenu, test } from './fixtures';

const cards = (page: Page) => page.getByRole('list', { name: 'Replays' }).getByRole('listitem');
const stored = (page: Page) =>
  page.evaluate(() => window.__hw!.idb.list<StoredReplay>('replays', { reverse: true }));

test('two finished games both appear, newest first, and stay after a reload', async ({ page }) => {
  await openMenu(page);
  const first = await finishGame(page);
  const second = await finishGame(page);

  await page.getByRole('button', { name: 'Replays' }).click();
  await expect(cards(page)).toHaveCount(2);
  for (const [i, score] of [second, first].entries()) {
    await expect(cards(page).nth(i)).toContainText('Verrow');
    await expect(cards(page).nth(i).getByRole('definition').first()).toHaveText(
      score.toLocaleString('en-US'),
    );
  }
  await page.reload();
  await expect(cards(page)).toHaveCount(2);
});

test('a starred replay outlives pruning, and an exported file imports back and plays', async ({ page }) => {
  await openMenu(page);
  await finishGame(page);
  await page.getByRole('button', { name: 'Replays' }).click();
  await expect(cards(page)).toHaveCount(1);
  const star = cards(page).getByRole('button', { name: 'Star' });
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');

  // Export it, then bury it under 20 newer replays: importing the file back saves one more, which prunes.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    cards(page)
      .getByRole('button', { name: /^Export/ })
      .click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^verrow-\d+-seed\d+\.headway$/);
  const text = await readFile((await download.path())!, 'utf8');
  await page.evaluate(async () => {
    const { value } = (await window.__hw!.idb.list<StoredReplay>('replays'))[0]!;
    for (let i = 0; i < 20; i++)
      await window.__hw!.idb.put('replays', { replay: { ...value.replay, createdAt: i }, starred: false });
  });
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'mine.headway', mimeType: 'application/json', buffer: Buffer.from(text) });
  await expect(page.getByRole('status')).toHaveText('Added mine.headway');

  const kept = await stored(page);
  expect(kept).toHaveLength(21); // the newest 20, the import among them, and the starred one
  expect(kept.filter((e) => e.value.starred)).toHaveLength(1);
  await expect(cards(page)).toHaveCount(21);
  const imported = kept[0]!.value.replay;
  expect(imported).toEqual(JSON.parse(text) as ReplayFile);
  expect(await page.evaluate((r) => window.__hw!.replayHash(r), imported)).toBe(imported.finalHash);

  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'notes.headway', mimeType: 'application/json', buffer: Buffer.from('{"v":1}') });
  await expect(page.getByRole('status')).toContainText("notes.headway isn't a replay:");
  await expect(cards(page)).toHaveCount(21);
});

test('with none it says so; delete asks first', async ({ page }) => {
  await openMenu(page);
  await page.getByRole('button', { name: 'Replays' }).click();
  await expect(page.getByRole('heading', { name: 'No replays yet' })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await finishGame(page);
  await page.getByRole('button', { name: 'Replays' }).click();
  await cards(page)
    .getByRole('button', { name: /^Delete/ })
    .click();
  const confirm = page.getByRole('dialog', { name: 'Delete this replay?' });
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(cards(page)).toHaveCount(1);
  await cards(page)
    .getByRole('button', { name: /^Delete/ })
    .click();
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { name: 'No replays yet' })).toBeVisible();
  expect(await stored(page)).toHaveLength(0);
});
