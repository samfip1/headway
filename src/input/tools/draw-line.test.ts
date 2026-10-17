import { beforeAll, describe, expect, test } from 'vitest';
import { Camera } from '@/render/camera';
import type { LinePreview } from '@/render/renderer';
import { fixtureCity, makeWorld } from '@/sim/testing';
import type { Command, RejectReason, Vec } from '@/sim/types';
import type { PointerInfo } from '../attach';
import type { Hit } from '../hit';
import { drawLineTool } from './draw-line';

const win = new EventTarget(); // the tool listens for Esc on the window
beforeAll(() => {
  globalThis.addEventListener = win.addEventListener.bind(win) as typeof addEventListener;
  globalThis.removeEventListener = win.removeEventListener.bind(win) as typeof removeEventListener;
});

/** Stations 1–3 west of the fixture river (x 560–600), 4 across it. */
function setup({ crossings = 2, lines = 3 } = {}) {
  const w = makeWorld({
    city: { ...fixtureCity(), start: { lines, locos: 0, cars: 0, crossings, interchanges: 0 } },
    stations: [
      ['res', 100, 300],
      ['off', 250, 300],
      ['ret', 400, 300],
      ['res', 800, 300],
    ],
  });
  const camera = new Camera(w.city.bounds);
  camera.resize(1000, 600);
  camera.zoom = 1;
  camera.x = 500;
  camera.y = 300;
  const view: { preview: LinePreview | null } = { preview: null };
  const committed: Command[] = [];
  const said: (RejectReason | null)[] = [];
  let full = 0;
  const tool = drawLineTool({
    world: () => w,
    camera,
    view,
    commit: (c) => committed.push(c),
    feedback: { explain: (r) => said.push(r), added: () => {}, full: () => full++ },
  });
  const at = (x: number, y: number, hit: Hit | null = null): PointerInfo<Hit> => ({
    screen: camera.worldToScreen({ x, y }, { x: 0, y: 0 }),
    world: { x, y },
    kind: 'mouse',
    hit,
    tap: false,
  });
  /** Press on station `id` (at its position) and drag through the points. */
  const drag = (id: number, ...pts: Vec[]) => {
    const s = w.stations.find((st) => st.id === id)!;
    expect(tool.onDown(at(s.pos.x, s.pos.y, { kind: 'station', id }))).toBe(true);
    for (const p of pts) tool.onMove(at(p.x, p.y));
  };
  const release = () => tool.onUp(at(0, 0));
  return { w, camera, view, tool, committed, said, drag, release, full: () => full };
}

const v = (x: number, y: number) => ({ x, y });

describe('draw-line tool', () => {
  test('a drag over three stations builds a line through them, in order; the preview shows its path', () => {
    const t = setup();
    t.drag(1, v(250, 300), v(400, 310));
    expect(t.view.preview!.path).toEqual([v(100, 300), v(250, 300), v(400, 300)]);
    expect(t.view.preview!.target).toBe(3);
    t.release();
    expect(t.committed).toEqual([{ t: 'line.create', stops: [1, 2, 3] }]);
    expect(t.view.preview).toBeNull();
  });

  test('a fast drag still picks up a station it jumped over between two moves', () => {
    const t = setup();
    t.drag(1, v(450, 300)); // passes over 2 and 3 in one move
    t.release();
    expect(t.committed).toEqual([{ t: 'line.create', stops: [1, 2, 3] }]);
  });

  test('passing back over the stop just added takes it off; a single stop builds nothing', () => {
    const t = setup();
    t.drag(1, v(250, 300), v(250, 380), v(250, 300)); // onto 2, off it, back on
    expect(t.view.preview!.path).toEqual([v(100, 300)]);
    t.release();
    expect(t.committed).toEqual([]);
  });

  test('resting on the edge of the stop just added does not take it off', () => {
    const t = setup();
    t.drag(1, v(250, 300), v(250, 300 + 22 * 1.1), v(250, 300 + 22 * 0.9));
    t.release();
    expect(t.committed).toEqual([{ t: 'line.create', stops: [1, 2] }]);
  });

  test('a refused step is explained, turns the preview red, and the rest of the line still builds', () => {
    const t = setup({ crossings: 0 });
    t.drag(1, v(250, 300), v(400, 300), v(800, 300));
    expect(t.said.at(-1)).toBe('noCrossing');
    expect(t.view.preview!.invalid).toBe(true);
    expect(t.view.preview!.path).toEqual([v(100, 300), v(250, 300), v(400, 300)]);
    t.tool.onMove({ screen: v(0, 0), world: v(700, 450), kind: 'mouse', hit: null, tap: false });
    expect(t.view.preview!.invalid).toBe(false);
    t.release();
    expect(t.committed).toEqual([{ t: 'line.create', stops: [1, 2, 3] }]);
  });

  test('going back to a stop already on the line is refused as a duplicate', () => {
    const t = setup();
    t.drag(1, v(250, 300), v(400, 300), v(250, 300));
    expect(t.said.at(-1)).toBe('duplicateStop');
  });

  test('Esc drops the line being drawn, and the hotkeys never see that Esc', () => {
    const t = setup();
    t.drag(1, v(250, 300));
    const esc = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' });
    win.dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(true);
    expect(t.view.preview).toBeNull();
    t.release();
    expect(t.committed).toEqual([]);
    const later = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' });
    win.dispatchEvent(later); // the listener went with the drag
    expect(later.defaultPrevented).toBe(false);
  });

  test('a cancelled pointer drops the line', () => {
    const t = setup();
    t.drag(1, v(250, 300));
    t.tool.onCancel();
    t.release();
    expect(t.committed).toEqual([]);
    expect(t.view.preview).toBeNull();
  });

  test('with every line in use, a drag from a station pans and says so once', () => {
    const t = setup({ lines: 0 });
    const x = t.camera.x;
    t.drag(1, v(150, 300), v(200, 300));
    expect(t.camera.x).toBeLessThan(x);
    expect(t.full()).toBe(1);
    expect(t.view.preview).toBeNull();
    t.release();
    expect(t.committed).toEqual([]);
  });

  test('a press off any station is left to the map', () => {
    const t = setup();
    expect(t.tool.onDown({ screen: v(0, 0), world: v(50, 50), kind: 'mouse', hit: null, tap: false })).toBe(
      false,
    );
  });
});
