// Memory soak (PERF-004, tech spec §15): a long game and many restarts must not leak. Nightly only, Chromium only
// (the heap snapshots come from the DevTools protocol): `npm run soak`. About 15 minutes, the two tests side by side.
import type { CDPSession, Page } from '@playwright/test';
import { drag, expect, newGame, openMenu, stationsOnPage, test } from './fixtures';

test.skip(!process.env.SOAK, 'nightly only: npm run soak');

const TICKS_PER_MINUTE = 30 * 60; // TICK_HZ 30

/**
 * A heap snapshot, which collects garbage first, reduced to what a leak would grow: the bytes of every JS object
 * the page holds, and the number of detached DOM nodes. V8's compiled code and Blink's own native memory (style
 * caches, layout-shift entries, history entries) are left out: they keep growing for minutes while the JIT warms
 * up, with or without a leak, and the browser caps them itself (D-105).
 */
async function heap(cdp: CDPSession) {
  let json = '';
  const chunk = ({ chunk }: { chunk: string }) => void (json += chunk);
  cdp.on('HeapProfiler.addHeapSnapshotChunk', chunk);
  await cdp.send('HeapProfiler.takeHeapSnapshot');
  cdp.off('HeapProfiler.addHeapSnapshotChunk', chunk);
  const { snapshot, nodes } = JSON.parse(json) as {
    snapshot: { meta: { node_fields: string[]; node_types: [string[]] } };
    nodes: number[];
  };
  const fields = snapshot.meta.node_fields;
  const [type, size, detached] = ['type', 'self_size', 'detachedness'].map((f) => fields.indexOf(f));
  const types = snapshot.meta.node_types[0];
  const out = { bytes: 0, detached: 0 };
  for (let i = 0; i < nodes.length; i += fields.length) {
    const t = types[nodes[i + type!]!];
    if (t !== 'code' && t !== 'native') out.bytes += nodes[i + size!]!;
    if (nodes[i + detached!] === 2) out.detached++;
  }
  return out;
}

/** What a leak would also show: listeners on long-lived targets, frame loops left running, canvases left behind. */
const live = (page: Page) =>
  page.evaluate(() => ({
    listeners: window.__hw!.listeners,
    frames: window.__hw!.frames,
    canvases: document.querySelectorAll('canvas').length,
  }));

const mb = (bytes: number) => Math.round(bytes / 10_000) / 100;
const percent = (from: number, to: number) => Math.round((to / from - 1) * 1000) / 10;

test('an hour of the reference scenario at 4×: the heap grows at most 10 % from minute 10 to minute 60', async ({
  page,
}, info) => {
  test.setTimeout(30 * 60_000);
  const cdp = await page.context().newCDPSession(page);
  // The reference scenario (PERF-002) already has Zen's rules with demand on: unlimited, no game over, no upgrades.
  // Overflow is 'giveUp' instead of Zen's 'ignore', so the queues stay capped and the world stays the same size;
  // under 'ignore' an unattended hour piles up tens of thousands of passengers, which is game state, not a leak.
  await page.goto('/?scenario=stress');
  await page.waitForFunction(() => window.__hw?.ready);
  await newGame(page);
  await page.waitForFunction(() => window.__hw?.game);
  const start = await page.evaluate(() => {
    const w = window.__hw!.world!() as { tick: number; rules: { overflow: string } };
    w.rules.overflow = 'giveUp';
    return w.tick;
  });
  const samples: { minute: number; heap: Awaited<ReturnType<typeof heap>>; passengers: number }[] = [];
  let at10: Awaited<ReturnType<typeof live>> | undefined;
  for (let minute = 10; minute <= 60; minute += 10) {
    // A function, not a string: the page's CSP has no 'unsafe-eval' (RELEASE-002)
    const due = start + minute * TICKS_PER_MINUTE;
    await page.waitForFunction((due) => (window.__hw!.world!() as { tick: number }).tick >= due, due, {
      timeout: 10 * 60_000,
      polling: 1000,
    });
    const passengers = await page.evaluate(() => {
      const w = window.__hw!.world!() as {
        stations: { waiting: unknown[] }[];
        trains: { riders: unknown[] }[];
      };
      return [...w.stations.map((s) => s.waiting), ...w.trains.map((t) => t.riders)].flat().length;
    });
    samples.push({ minute, heap: await heap(cdp), passengers });
    at10 ??= await live(page);
  }
  const [first, last] = [samples[0]!.heap, samples.at(-1)!.heap];
  const result = {
    growthPercent: percent(first.bytes, last.bytes),
    samples: samples.map((s) => ({ ...s, heap: mb(s.heap.bytes), detached: s.heap.detached })),
  };
  console.log(`soak, an hour at 4×: ${JSON.stringify(result)}`);
  await info.attach('soak-hour.json', {
    body: JSON.stringify(result, null, 2),
    contentType: 'application/json',
  });
  expect(await live(page)).toEqual(at10);
  expect(last.detached).toBeLessThanOrEqual(first.detached);
  expect(last.bytes).toBeLessThanOrEqual(first.bytes * 1.1);
});

test('20 rounds of start, play 30 s and quit: the heap stays within 5 % of the first round', async ({
  page,
}, info) => {
  test.setTimeout(25 * 60_000);
  const cdp = await page.context().newCDPSession(page);
  await openMenu(page);
  const rounds: Awaited<ReturnType<typeof heap>>[] = [];
  let afterFirst: Awaited<ReturnType<typeof live>> | undefined;
  const lines = () => page.evaluate(() => (window.__hw!.world!() as { lines: unknown[] }).lines.length);
  for (let i = 0; i < 20; i++) {
    await newGame(page);
    await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeVisible();
    // Play: a line through the first three stations, drawn with the pointer, then 30 s at 4×.
    await page.evaluate(() => window.__hw!.stepTicks!(60)); // the opening stations appear
    await page.evaluate(() => new Promise(requestAnimationFrame)); // and the camera settles on them
    await drag(page, await stationsOnPage(page, 3));
    await expect.poll(lines).toBe(1);
    await page.evaluate(() => (window.__hw!.game as { setSpeed(s: 4): void }).setSpeed(4));
    await page.waitForTimeout(30_000);
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('button', { name: 'Quit to menu' }).click();
    await expect(page.getByRole('heading', { name: 'Linesmith' })).toBeVisible();
    rounds.push(await heap(cdp));
    afterFirst ??= await live(page);
  }
  const [first, last] = [rounds[0]!, rounds.at(-1)!];
  const result = {
    growthPercent: percent(first.bytes, last.bytes),
    heapMB: rounds.map((r) => mb(r.bytes)),
    detached: rounds.map((r) => r.detached),
  };
  console.log(`soak, 20 restarts: ${JSON.stringify(result)}`);
  await info.attach('soak-restarts.json', {
    body: JSON.stringify(result, null, 2),
    contentType: 'application/json',
  });
  await expect.poll(() => live(page)).toEqual(afterFirst);
  expect(last.detached).toBeLessThanOrEqual(first.detached);
  expect(last.bytes).toBeLessThanOrEqual(first.bytes * 1.05);
});
