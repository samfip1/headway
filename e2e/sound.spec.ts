// Sound (SOUND-001): there is no AudioContext until the player's first gesture. After it, button presses and game
// events start sounds, and mute stops them.
import { KEY } from '@/persist/settings';
import { expect, newGame, openMenu, test } from './fixtures';

type Count = { contexts: number; starts: number };
type Live = {
  stations: { id: number }[];
  lines: { id: number }[];
  inv: { crossings: number; owned: { crossings: number } };
};
declare global {
  interface Window {
    __audio: Count;
  }
}

test('silent until the first gesture, then sounds follow events and the mute setting', async ({ page }) => {
  // Count contexts made and sound sources started
  await page.addInitScript(() => {
    window.__audio = { contexts: 0, starts: 0 };
    const Real = AudioContext;
    window.AudioContext = class extends Real {
      constructor(o?: AudioContextOptions) {
        super(o);
        window.__audio.contexts++;
      }
    };
    // Some engines give the buffer source a start of its own
    for (const C of [OscillatorNode, AudioBufferSourceNode]) {
      const start = C.prototype.start;
      C.prototype.start = function (when?: number) {
        window.__audio.starts++;
        start.call(this, when);
      };
    }
  });
  const count = () => page.evaluate(() => ({ ...window.__audio }));
  await openMenu(page);
  await page.evaluate(() => new Promise(requestAnimationFrame));
  expect(await count()).toEqual({ contexts: 0, starts: 0 }); // the attract-mode map is running, but silent

  await newGame(page);
  await page.waitForFunction(() => window.__hw?.game);
  expect((await count()).contexts).toBe(1);
  expect((await count()).starts).toBeGreaterThan(0); // the press

  // Paused, so the only sounds are the edits' own. Spare crossings, so neither edit is refused.
  const ids = await page.evaluate(() => {
    const hw = window.__hw!;
    (hw.game as { pause(): void }).pause();
    hw.stepTicks!(60); // the opening stations
    const w = hw.world!() as unknown as Live; // test setup only: the live world
    w.inv.crossings = w.inv.owned.crossings = 9;
    return w.stations.map((s) => s.id);
  });
  const before = (await count()).starts;
  await page.evaluate((stops) => window.__hw!.queue!({ t: 'line.create', stops }), ids.slice(0, 2));
  await expect.poll(async () => (await count()).starts).toBe(before + 1); // the rising glide: one oscillator

  await page.evaluate(({ k, v }) => dispatchEvent(new StorageEvent('storage', { key: k, newValue: v })), {
    k: KEY,
    v: JSON.stringify({ v: 1, mute: true }),
  });
  await page.evaluate((stop) => {
    const hw = window.__hw!;
    const line = (hw.world!() as unknown as Live).lines[0]!.id;
    hw.queue!({ t: 'line.extend', line, end: 'tail', stop });
  }, ids[2]!);
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await page.evaluate(() => new Promise(requestAnimationFrame));
  expect((await count()).starts).toBe(before + 1);
});

test('a run plays its city’s bed, and leaving the run stops it (SOUND-003)', async ({ page }) => {
  // Count the looping noise sources started and stopped: only the bed loops
  await page.addInitScript(() => {
    const w = window as unknown as { beds: { started: number; stopped: number } };
    w.beds = { started: 0, stopped: 0 };
    const { start, stop } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (...a: Parameters<typeof start>) {
      if (this.loop) w.beds.started++;
      start.apply(this, a);
    };
    AudioBufferSourceNode.prototype.stop = function (...a: Parameters<typeof stop>) {
      if (this.loop) w.beds.stopped++;
      stop.apply(this, a);
    };
  });
  const beds = () => page.evaluate(() => ({ ...(window as unknown as { beds: object }).beds }));
  await openMenu(page);
  expect(await beds()).toEqual({ started: 0, stopped: 0 }); // the menu has no bed
  await newGame(page, 'Port Calla');
  await page.waitForFunction(() => window.__hw?.game);
  await expect.poll(beds).toEqual({ started: 2, stopped: 0 }); // the hum and the bay
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('dialog', { name: 'Paused' }).getByRole('button', { name: 'Quit to menu' }).click();
  await expect.poll(beds).toEqual({ started: 2, stopped: 2 });
});
