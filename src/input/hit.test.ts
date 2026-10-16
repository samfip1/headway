import { describe, expect, test } from 'vitest';
import { applyCommand } from '@/sim/commands';
import { makeWorld } from '@/sim/testing';
import { Camera } from '@/render/camera';
import type { View } from '@/render/renderer';
import {
  addHitLayer,
  chevronHits,
  HIT_PRIORITY,
  HIT_PX,
  HIT_PX_COARSE,
  hitTest,
  hitTrain,
  type Hit,
} from './hit';

const w = makeWorld({
  stations: [
    ['res', 100, 100],
    ['off', 130, 100],
    ['ret', 400, 400],
  ],
});
const [a, b, c] = w.stations.map((s) => s.id) as [number, number, number];
const at = (x: number, y: number, zoom = 1, coarse = false) => ({ ...hitTest(w, { x, y }, zoom, coarse) });

describe('hitTest', () => {
  test('a station is hit up to the radius and not past it', () => {
    expect(at(400 + HIT_PX, 400)).toEqual({ kind: 'station', id: c });
    expect(at(400 + HIT_PX + 0.01, 400)).toEqual({ kind: 'empty' });
    expect(at(400, 400 - HIT_PX)).toEqual({ kind: 'station', id: c });
  });

  test('touch gets the larger radius', () => {
    expect(at(400 + 25, 400)).toEqual({ kind: 'empty' });
    expect(at(400 + 25, 400, 1, true)).toEqual({ kind: 'station', id: c });
    expect(at(400 + HIT_PX_COARSE + 0.01, 400, 1, true)).toEqual({ kind: 'empty' });
  });

  test('the radius is in screen pixels, so it scales with zoom', () => {
    // At zoom 2, 22 px is 11 world units; at zoom 0.5 it is 44.
    expect(at(400 + 12, 400, 2)).toEqual({ kind: 'empty' });
    expect(at(400 + 11, 400, 2)).toEqual({ kind: 'station', id: c });
    expect(at(400 + 44, 400, 0.5)).toEqual({ kind: 'station', id: c });
    expect(at(400 + 45, 400, 0.5)).toEqual({ kind: 'empty' });
  });

  test('when two stations are in range, the nearer wins', () => {
    expect(at(110, 100)).toEqual({ kind: 'station', id: a });
    expect(at(120, 100)).toEqual({ kind: 'station', id: b });
    expect(at(115.01, 100)).toEqual({ kind: 'station', id: b });
  });

  test('the result object is reused, not allocated per call', () => {
    const p = { x: 100, y: 100 };
    expect(hitTest(w, p, 1, false)).toBe(hitTest(w, { x: 130, y: 100 }, 1, false));
  });

  test('registered layers run in priority order around stations, and can be removed', () => {
    const tab: Hit = { kind: 'tab', line: 7, end: 'head' };
    const leg: Hit = { kind: 'leg', line: 7, leg: 0, t: 0.5 };
    const removeLeg = addHitLayer({ priority: HIT_PRIORITY.leg, test: () => leg });
    expect(at(100, 100)).toEqual({ kind: 'station', id: a }); // stations beat legs
    expect(at(250, 250)).toEqual(leg); // nothing else there
    const removeTab = addHitLayer({
      priority: HIT_PRIORITY.tab,
      test: (_, p, r) => (p.x < 100 + r ? tab : null),
    });
    expect(at(100, 100)).toEqual(tab); // tabs beat stations
    removeTab();
    removeLeg();
    expect(at(250, 250)).toEqual({ kind: 'empty' });
  });
});

describe('tabs and legs (INPUT-004)', () => {
  // A ─ B, then down to C: a tab past A to the west, and past C to the south
  const lw = makeWorld({
    stations: [
      ['res', 100, 300],
      ['off', 300, 300],
      ['ret', 300, 500],
    ],
    lines: [[0, 1, 2]],
  });
  const [la, lb, lc] = lw.stations.map((s) => s.id) as [number, number, number];
  const line = lw.lines[0]!.id;
  const on = (x: number, y: number) => ({ ...hitTest(lw, { x, y }, 1, false) });

  test("a tab is hit at its crossbar, 22 units out from the terminus along the line's last leg", () => {
    expect(on(78, 300)).toEqual({ kind: 'tab', line, end: 'head' });
    expect(on(300, 522)).toEqual({ kind: 'tab', line, end: 'tail' });
    expect(on(300, 522 + HIT_PX)).toEqual({ kind: 'tab', line, end: 'tail' });
  });

  test('only the outer half of the stem belongs to the tab, so the terminus station keeps its presses', () => {
    expect(on(100, 300)).toEqual({ kind: 'station', id: la }); // 22 from the crossbar: in reach, but the station's
    expect(on(300, 510)).toEqual({ kind: 'station', id: lc }); // 12 from the crossbar, 10 from C
    expect(on(300, 512)).toEqual({ kind: 'tab', line, end: 'tail' }); // past the stem's midpoint
  });

  test('a leg is hit along the drawn line, with which leg and how far along it', () => {
    expect(on(200, 306)).toEqual({ kind: 'leg', line, leg: 0, t: 0.5 });
    expect(on(295, 450)).toEqual({ kind: 'leg', line, leg: 1, t: 0.75 });
    expect(on(200, 300 + HIT_PX + 0.01)).toEqual({ kind: 'empty' });
    expect(on(290, 300)).toEqual({ kind: 'station', id: lb }); // stations beat legs
  });

  test('a loop has no tabs, and its closing leg is the last one', () => {
    const loop = makeWorld({
      stations: [
        ['res', 100, 100],
        ['off', 300, 100],
        ['ret', 300, 300],
      ],
      lines: [[0, 1, 2]],
    });
    const id = loop.lines[0]!.id;
    expect(hitTest(loop, { x: 300, y: 330 }, 1, false).kind).toBe('tab'); // past C, out of its reach
    applyCommand(loop, { t: 'line.extend', line: id, end: 'tail', stop: loop.stations[0]!.id }, []);
    expect(hitTest(loop, { x: 300, y: 330 }, 1, false).kind).toBe('empty');
    expect({ ...hitTest(loop, { x: 300, y: 200 }, 1, false) }).toMatchObject({ kind: 'leg', leg: 1 });
    expect({ ...hitTest(loop, { x: 200, y: 200 }, 1, false) }).toMatchObject({ kind: 'leg', leg: 2 });
  });
});

describe('trains (INPUT-005)', () => {
  // A ─ B with its train, which starts standing at A
  const tw = makeWorld({
    stations: [
      ['res', 100, 300],
      ['off', 300, 300],
    ],
    lines: [[0, 1]],
  });
  const [ta] = tw.stations.map((s) => s.id) as [number];
  const train = tw.trains[0]!;
  const on = (x: number, y: number) => ({ ...hitTest(tw, { x, y }, 1, false) });

  test('a train standing at a stop leaves the station its presses, so a line can still start there', () => {
    expect(on(105, 300)).toEqual({ kind: 'station', id: ta });
    expect(hitTrain(tw, { x: 105, y: 300 }, HIT_PX)).toMatchObject({ id: train.id, d: 5 }); // the drop tool's test
  });

  test('a train between stops is hit before the line under it, and reaches further with carriages', () => {
    train.dist = 100; // at (200, 300)
    expect(on(200 + HIT_PX, 300)).toMatchObject({ kind: 'train', id: train.id });
    expect(on(200 + HIT_PX + 1, 300)).toEqual({ kind: 'leg', line: tw.lines[0]!.id, leg: 0, t: 0.615 });
    train.cars = 2;
    expect(on(200 + HIT_PX + 1, 300)).toMatchObject({ kind: 'train', id: train.id });
  });
});

describe('edge indicators (CANVAS-009)', () => {
  test('a plate is hit in screen pixels, before anything on the map under it, and the nearer of two wins', () => {
    const camera = new Camera({ w: 1000, h: 1000 });
    camera.resize(500, 500);
    camera.zoom = 2;
    const view = { camera, chevrons: [] } as unknown as View;
    const remove = addHitLayer(chevronHits(view));
    try {
      // A plate drawn right over station a, and another 30 px to its right.
      const s = camera.worldToScreen(w.stations[0]!.pos, { x: 0, y: 0 });
      view.chevrons.push({ station: c, x: s.x, y: s.y, r: 16 }, { station: b, x: s.x + 30, y: s.y, r: 16 });
      expect(at(100, 100, 2)).toEqual({ kind: 'chevron', id: c });
      expect(at(100 + 20 / 2, 100, 2)).toEqual({ kind: 'chevron', id: b }); // 20 px right: nearer the second
      expect(at(100 + (30 + HIT_PX + 1) / 2, 100, 2).kind).not.toBe('chevron'); // past both
      // Two stations behind one corner share a spot: the one drawn on top, last in the list, takes the press.
      view.chevrons.push({ station: a, x: s.x, y: s.y, r: 16 });
      expect(at(100, 100, 2)).toEqual({ kind: 'chevron', id: a });
      view.chevrons.length = 0;
      expect(at(100, 100, 2)).toEqual({ kind: 'station', id: a });
    } finally {
      remove();
    }
  });
});
