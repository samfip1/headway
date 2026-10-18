import { beforeAll, describe, expect, test } from 'vitest';
import { Camera } from '@/render/camera';
import type { LinePreview } from '@/render/renderer';
import { applyCommand } from '@/sim/commands';
import { fixtureCity, makeWorld } from '@/sim/testing';
import type { Command, Line, RejectReason, Vec } from '@/sim/types';
import type { PointerInfo } from '../attach';
import { hitTest, type Hit } from '../hit';
import { commandFor, editLineTool } from './edit-line';

const win = new EventTarget(); // the tool listens for Esc on the window
beforeAll(() => {
  globalThis.addEventListener = win.addEventListener.bind(win) as typeof addEventListener;
  globalThis.removeEventListener = win.removeEventListener.bind(win) as typeof removeEventListener;
});

// Stations 1–5 west of the fixture river (x 560–600), 6 across it:
//            4 (250,150)
// 1 (100,300) ─ 2 (250,300) ─ 3 (400,300) ─ 5 (500,300) │river│ 6 (800,300)
const [A, B, C, D, F] = [1, 2, 3, 4, 5];

function setup(stops: number[], { loop = false, crossings = 2 } = {}) {
  const w = makeWorld({
    city: { ...fixtureCity(), start: { lines: 3, locos: 0, cars: 0, crossings, interchanges: 0 } },
    stations: [
      ['res', 100, 300],
      ['off', 250, 300],
      ['ret', 400, 300],
      ['hos', 250, 150],
      ['res', 500, 300],
      ['off', 800, 300],
    ],
    lines: [stops.map((id) => id - 1)],
  });
  const line = w.lines[0]!;
  if (loop) applyCommand(w, { t: 'line.extend', line: line.id, end: 'tail', stop: stops[0]! }, []);
  const camera = new Camera(w.city.bounds);
  camera.resize(1000, 600);
  camera.zoom = 1;
  camera.x = 500;
  camera.y = 300;
  const view: { preview: LinePreview | null } = { preview: null };
  const committed: Command[] = [];
  const said: (RejectReason | null)[] = [];
  const tool = editLineTool({
    world: () => w,
    camera,
    view,
    commit: (c) => {
      committed.push(c);
      applyCommand(w, c, []);
    },
    feedback: { explain: (r) => said.push(r), added: () => {} },
  });
  const at = (p: Vec, hit: Hit | null = null): PointerInfo<Hit> => ({
    screen: camera.worldToScreen(p, { x: 0, y: 0 }),
    world: p,
    kind: 'mouse',
    hit,
    tap: false,
  });
  /** Press at `from` (whatever is there) and drag through the points. */
  const drag = (from: Vec, ...pts: Vec[]) => {
    const hit = { ...hitTest(w, from, 1, false) };
    expect(tool.onDown(at(from, hit)), `press on ${hit.kind}`).toBe(true);
    for (const p of pts) tool.onMove(at(p));
  };
  const release = () => tool.onUp(at({ x: 0, y: 0 }));
  const pos = (id: number) => w.stations.find((s) => s.id === id)!.pos;
  return { w, line, view, tool, committed, said, drag, release, pos, at };
}

const v = (x: number, y: number) => ({ x, y });

describe('tab drag', () => {
  test('passing over a station extends the line to it; the preview shows the new line in place of the old', () => {
    const t = setup([A, B]);
    t.drag(v(272, 300), v(330, 300), v(400, 305));
    expect(t.view.preview).toMatchObject({
      line: t.line.id,
      slot: t.line.slot,
      path: [v(100, 300), v(250, 300), v(400, 300)],
      band: [v(400, 300), v(400, 305)],
      target: C,
      invalid: false,
    });
    t.release();
    expect(t.committed).toEqual([{ t: 'line.extend', line: t.line.id, end: 'tail', stop: C }]);
    expect(t.view.preview).toBeNull();
  });

  test('extending by several stops is one atomic replaceStops', () => {
    const t = setup([A, B]);
    t.drag(v(272, 300), v(520, 300)); // one fast move over 3 and 5
    t.release();
    expect(t.committed).toEqual([
      { t: 'line.replaceStops', line: t.line.id, stops: [A, B, C, F], loop: false },
    ]);
  });

  test('the head tab extends the head', () => {
    const t = setup([B, C]);
    t.drag(v(228, 300), v(100, 300));
    t.release();
    expect(t.committed).toEqual([{ t: 'line.extend', line: t.line.id, end: 'head', stop: A }]);
  });

  test('dragging back over stops cuts the line back to them, one stop or several', () => {
    const one = setup([A, B, C]);
    one.drag(v(422, 300), v(250, 300));
    one.release();
    expect(one.committed).toEqual([{ t: 'line.truncate', line: one.line.id, end: 'tail' }]);

    const two = setup([A, B, C, F]);
    two.drag(v(522, 300), v(250, 300));
    two.release();
    expect(two.committed).toEqual([
      { t: 'line.replaceStops', line: two.line.id, stops: [A, B], loop: false },
    ]);
  });

  test('an extension then a step back is undone, and nothing is sent', () => {
    const t = setup([A, B]);
    t.drag(v(272, 300), v(400, 300), v(250, 300));
    expect(t.view.preview!.path).toEqual([v(100, 300), v(250, 300)]);
    t.release();
    expect(t.committed).toEqual([]);
  });

  test('cutting back onto the other terminus deletes the line; coming off it again brings the line back', () => {
    const t = setup([A, B, C]);
    t.drag(v(422, 300), v(250, 300), v(100, 300));
    expect(t.view.preview).toMatchObject({ path: [], band: [v(100, 300), v(100, 300)], invalid: false });
    t.tool.onMove(t.at(v(250, 300))); // still held: back out over 2 restores [A, B]
    expect(t.view.preview!.path).toEqual([v(100, 300), v(250, 300)]);
    t.tool.onMove(t.at(v(100, 300)));
    t.release();
    expect(t.committed).toEqual([{ t: 'line.delete', line: t.line.id }]);
    expect(t.w.lines).toEqual([]);
  });

  test('passing over the other terminus closes a loop; passing back over the dragged end opens it again', () => {
    const t = setup([A, B, D]);
    t.drag(v(250, 128), v(100, 300));
    expect(t.view.preview!.path.at(-1)).toEqual(v(100, 300)); // the closing leg back to 1
    expect(t.view.preview!.band[0]).toEqual(v(100, 300));
    t.tool.onMove(t.at(v(250, 150))); // back over 4: open again
    expect(t.view.preview!.path.at(-1)).toEqual(v(250, 150));
    t.tool.onMove(t.at(v(100, 300))); // and closed again
    t.release();
    expect(t.committed).toEqual([{ t: 'line.extend', line: t.line.id, end: 'tail', stop: A }]);
    expect(t.w.lines[0]!.loop).toBe(true);
  });

  test("a closed loop can't be extended, and says so", () => {
    const t = setup([A, B, D]);
    t.drag(v(250, 128), v(100, 300), v(100, 450), v(400, 300));
    expect(t.said.at(-1)).toBe('notAllowed');
    t.release();
    expect(t.w.lines[0]!.loop).toBe(true);
  });

  test('a river crossing with no bridges left is refused and explained; the rest still goes through', () => {
    const t = setup([A, B], { crossings: 0 });
    t.drag(v(272, 300), v(400, 300), v(800, 300));
    expect(t.said.at(-1)).toBe('noCrossing');
    expect(t.view.preview!.invalid).toBe(true);
    t.release();
    expect(t.w.lines[0]!.stops).toEqual([A, B, C, F]);
  });

  test('Esc and a cancelled pointer drop the edit', () => {
    const t = setup([A, B]);
    t.drag(v(272, 300), v(400, 300));
    win.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape', preventDefault() {} }));
    expect(t.view.preview).toBeNull();
    t.release();
    t.drag(v(272, 300), v(400, 300));
    t.tool.onCancel();
    expect(t.view.preview).toBeNull();
    expect(t.committed).toEqual([]);
  });
});

describe('segment drag', () => {
  test('dropping a leg on a station off the line inserts it between the leg’s stops', () => {
    const t = setup([A, B, C]);
    t.drag(v(325, 300), v(300, 200), v(250, 155));
    expect(t.view.preview).toMatchObject({ target: D, band: [v(250, 150), v(250, 155)] });
    t.release();
    expect(t.committed).toEqual([{ t: 'line.insert', line: t.line.id, after: 1, stop: D }]);
  });

  test('while it hangs off no station, the leg is drawn from its two stops to the pointer', () => {
    const t = setup([A, B, C]);
    t.drag(v(325, 300), v(320, 220));
    expect(t.view.preview).toMatchObject({ band: [v(250, 300), v(320, 220), v(400, 300)], target: null });
  });

  test('carrying it off the station again, or dropping it on its own stops, changes nothing', () => {
    const t = setup([A, B, C]);
    t.drag(v(325, 300), v(250, 150), v(320, 220));
    expect(t.view.preview!.path).toEqual([v(100, 300), v(250, 300), v(400, 300)]);
    t.release();
    t.drag(v(325, 300), v(400, 300));
    expect(t.view.preview!.target).toBeNull();
    t.release();
    expect(t.committed).toEqual([]);
  });

  test('dropping a leg on the stop beyond either end skips the stop in between, removing it', () => {
    const far = setup([A, B, C]);
    far.drag(v(175, 300), v(400, 300));
    far.release();
    expect(far.committed).toEqual([{ t: 'line.removeStop', line: far.line.id, stop: B }]);

    const near = setup([A, B, C]);
    near.drag(v(325, 300), v(100, 300));
    near.release();
    expect(near.committed).toEqual([{ t: 'line.removeStop', line: near.line.id, stop: B }]);
  });

  test('a bypass on a loop keeps it closed (removeStop would open it), so it goes as replaceStops', () => {
    const t = setup([A, B, C, D], { loop: true });
    t.drag(v(175, 300), v(400, 300));
    t.release();
    expect(t.committed).toEqual([{ t: 'line.replaceStops', line: t.line.id, stops: [A, C, D], loop: true }]);
  });

  test('a stop further along the line is refused as already on it', () => {
    const t = setup([A, B, C, F]);
    t.drag(v(175, 300), v(500, 300));
    expect(t.said.at(-1)).toBe('duplicateStop');
    expect(t.view.preview).toMatchObject({ invalid: true, target: F });
    t.release();
    expect(t.committed).toEqual([]);
  });
});

test('presses on a station or on empty map are left to the other tools', () => {
  const t = setup([A, B]);
  const hit = (p: Vec) => ({ ...hitTest(t.w, p, 1, false) });
  expect(t.tool.onDown(t.at(v(100, 300), hit(v(100, 300))))).toBe(false);
  expect(t.tool.onDown(t.at(v(700, 100), hit(v(700, 100))))).toBe(false);
});

test('commandFor picks the one plain command a change amounts to', () => {
  const open: Line = { id: 9, slot: 0, stops: [1, 2, 3], loop: false, crossings: 0 };
  const loop: Line = { ...open, loop: true };
  expect(commandFor(open, [1, 2, 3], false)).toBeNull();
  expect(commandFor(open, [1, 2, 3], true)).toEqual({ t: 'line.extend', line: 9, end: 'tail', stop: 1 });
  expect(commandFor(open, [1, 2, 3, 4], false)).toMatchObject({ t: 'line.extend', end: 'tail', stop: 4 });
  expect(commandFor(open, [4, 1, 2, 3], false)).toMatchObject({ t: 'line.extend', end: 'head', stop: 4 });
  expect(commandFor(open, [1, 2], false)).toMatchObject({ t: 'line.truncate', end: 'tail' });
  expect(commandFor(open, [2, 3], false)).toMatchObject({ t: 'line.truncate', end: 'head' });
  expect(commandFor(open, [1, 4, 2, 3], false)).toMatchObject({ t: 'line.insert', after: 0, stop: 4 });
  expect(commandFor(open, [1, 3], false)).toMatchObject({ t: 'line.removeStop', stop: 2 });
  expect(commandFor(loop, [1, 2, 3, 4], true)).toMatchObject({ t: 'line.insert', after: 2, stop: 4 });
  expect(commandFor(loop, [1, 2, 3], false)).toMatchObject({ t: 'line.replaceStops' });
  expect(commandFor(open, [1], false)).toEqual({ t: 'line.delete', line: 9 });
});
