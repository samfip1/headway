// Waiting passengers (CANVAS-008) in the running game: stations with 3, 6 and 9 waiting, screenshotted for the
// report. Six fill a station; the 9-station's last three are overflow, drawn in --danger.
import { expect, openGame, test } from './fixtures';

type Pt = { x: number; y: number };
type Live = {
  stations: {
    id: number;
    pos: Pt;
    waiting: { id: number; dest: string; origin: number; bornTick: number }[];
  }[];
  netVersion: number;
  nextId: number;
};

test('stations with 3, 6 and 9 waiting: a glyph each, the overflow in danger', async ({ page }, info) => {
  await openGame(page);
  await page.evaluate(() => {
    const hw = window.__hw!;
    hw.stepTicks!(30);
    (hw.game as { pause(): void }).pause();
    const w = hw.world!() as unknown as Live; // test setup only: three stations in a column, the rest away
    const dests = ['off', 'ret', 'hos', 'uni', 'sta', 'air', 'prk', 'hbr', 'off'];
    w.stations.forEach((s, i) => {
      s.pos = i < 3 ? { x: 900, y: 300 + 100 * i } : { x: 150 + 60 * i, y: 950 };
      s.waiting = [];
      for (let k = 0; k < [3, 6, 9][i]! && i < 3; k++)
        s.waiting.push({ id: w.nextId++, dest: dests[k]!, origin: s.id, bornTick: 0 });
    });
    w.netVersion++;
    const cam = hw.camera as unknown as { autoFit: boolean; x: number; y: number; zoom: number };
    cam.autoFit = false;
    Object.assign(cam, { x: 940, y: 400, zoom: 2 });
  });
  await page.waitForTimeout(500); // the pop-ins finish

  /** Canvas pixels within 2 of `--danger` in every channel, around a world point. */
  const dangerNear = (y: number) =>
    page.evaluate((y) => {
      const hex = getComputedStyle(document.documentElement).getPropertyValue('--danger').trim();
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      const cam = window.__hw!.camera!;
      const p = cam.worldToScreen({ x: 940, y: y + 5 }, { x: 0, y: 0 });
      const canvas = document.querySelector('canvas')!;
      const k = canvas.width / canvas.getBoundingClientRect().width;
      const { data } = canvas.getContext('2d')!.getImageData((p.x - 60) * k, (p.y - 30) * k, 120 * k, 60 * k);
      let n = 0;
      for (let i = 0; i < data.length; i += 4)
        if (
          Math.abs(data[i]! - r!) <= 2 &&
          Math.abs(data[i + 1]! - g!) <= 2 &&
          Math.abs(data[i + 2]! - b!) <= 2
        )
          n++;
      return n;
    }, y);
  expect(await dangerNear(300)).toBe(0);
  expect(await dangerNear(400)).toBe(0);
  expect(await dangerNear(500)).toBeGreaterThan(10);

  await info.attach('3, 6 and 9 waiting', { body: await page.screenshot(), contentType: 'image/png' });
});
