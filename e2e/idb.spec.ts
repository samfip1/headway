// The IndexedDB wrapper (PERSIST-002) against each browser's real IndexedDB, and its in-memory fallback.
import type { Page } from '@playwright/test';
import { NO_STORAGE } from '@/persist/idb';
import { expect, newGame, openMenu, test } from './fixtures';

/** Every operation once, on a save slot and on the auto-numbered replays store. */
const roundTrip = (page: Page) =>
  page.evaluate(async () => {
    const db = window.__hw!.idb;
    const n = (es: { value: unknown }[]) => es.map((e) => (e.value as { n: number }).n);
    await db.put('saves', { v: 1, week: 2 }, 'continue');
    const ids = [
      await db.put('replays', { n: 1 }),
      await db.put('replays', { n: 2 }),
      await db.put('replays', { n: 3 }),
    ];
    const save = await db.get('saves', 'continue');
    const all = n(await db.list('replays'));
    const newest = n(await db.list('replays', { reverse: true, limit: 2 }));
    await db.del('replays', ids[1]!);
    const afterDel = n(await db.list('replays'));
    const deleted = await db.get('replays', ids[1]!);
    await db.clear('replays');
    return { save, all, newest, afterDel, deleted, cleared: await db.list('replays'), ids };
  });

function expectRoundTrip(r: Awaited<ReturnType<typeof roundTrip>>) {
  expect(r.save).toEqual({ v: 1, week: 2 });
  expect(r.all).toEqual([1, 2, 3]);
  expect(r.newest).toEqual([3, 2]);
  expect(r.afterDel).toEqual([1, 3]);
  expect(r.deleted).toBeUndefined();
  expect(r.cleared).toEqual([]);
  expect(r.ids[2]! > r.ids[0]!).toBe(true);
}

test('put, get, list, delete and clear round-trip, and data outlives a reload', async ({ page }) => {
  await openMenu(page);
  expectRoundTrip(await roundTrip(page));
  await page.reload();
  await page.waitForFunction(() => window.__hw?.ready);
  expect(await page.evaluate(() => window.__hw!.idb.get('saves', 'continue'))).toEqual({ v: 1, week: 2 });
  await expect(page.getByText(NO_STORAGE)).toHaveCount(0);
});

test('without IndexedDB it keeps data in memory and says so once', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'indexedDB', { value: undefined }));
  // The menu's save check is the first storage call, so the menu says it (UI-012).
  await openMenu(page);
  await expect(page.getByRole('status')).toHaveText(NO_STORAGE);
  expectRoundTrip(await roundTrip(page));
  // Once: the game doesn't say it again, and neither do later calls.
  await newGame(page);
  await page.waitForFunction(() => window.__hw?.game);
  await page.evaluate(() => window.__hw!.idb.put('saves', {}, 'continue'));
  await page.waitForTimeout(300);
  await expect(page.getByText(NO_STORAGE)).toHaveCount(0);
});
