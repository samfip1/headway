import { expect, test } from 'vitest';
import { makeWorld } from '@/sim/testing';
import { Camera } from './camera';
import { createRenderer, type Layer } from './renderer';
import { type CanvasTheme, css } from './theme';

const rgb = (r: number) => ({ r, g: 0, b: 0, a: 1 });
const themeWithLand = (r: number) => ({ land: rgb(r) }) as CanvasTheme;
const world = makeWorld();

/** A canvas whose 2D context records the calls the renderer makes. */
function fakeCanvas() {
  const calls: string[] = [];
  const ctx = {
    fillStyle: '',
    setTransform: (...m: number[]) => calls.push(`setTransform ${m.join(',')}`),
    fillRect: () => calls.push(`fillRect ${ctx.fillStyle}`),
    save: () => calls.push('save'),
    restore: () => calls.push('restore'),
  };
  const canvas = { width: 800, height: 600, getContext: () => ctx } as unknown as HTMLCanvasElement;
  return { canvas, calls };
}

test('a frame: backdrop, world layers through the camera, then screen layers in CSS px, each fenced', () => {
  const { canvas, calls } = fakeCanvas();
  const camera = new Camera({ w: 1000, h: 1000 });
  const made: string[] = [];
  const layer = (name: string) => () => {
    made.push(name);
    const draw: Layer = (_ctx, w, view, theme, t) => {
      expect(w).toBe(world);
      calls.push(`${name} alpha=${view.alpha} motion=${view.motion} land=${theme.land.r} t=${t}`);
    };
    return draw;
  };
  const r = createRenderer(canvas, {
    camera,
    theme: themeWithLand(1),
    motion: 'full',
    layers: { world: [layer('a'), layer('b')], screen: [layer('hud')] },
  });
  r.resize(400, 300, 2);
  expect(made).toEqual(['a', 'b', 'hud']); // one instance of each per renderer
  expect(camera.snap).toBe(false);

  r.draw(world, 0.25, 0.5);
  const k = 2 * camera.zoom;
  const cam = `setTransform ${k},0,0,${k},${2 * (200 - camera.x * camera.zoom)},${2 * (150 - camera.y * camera.zoom)}`;
  expect(calls.splice(0)).toEqual([
    'setTransform 1,0,0,1,0,0',
    `fillRect ${css(rgb(1))}`,
    cam,
    'save',
    'a alpha=0.25 motion=full land=1 t=0.5',
    'restore',
    'save',
    'b alpha=0.25 motion=full land=1 t=0.5',
    'restore',
    'setTransform 2,0,0,2,0,0',
    'save',
    'hud alpha=0.25 motion=full land=1 t=0.5',
    'restore',
  ]);

  // A theme change shows from the next frame; motion reaches the layers and the camera.
  r.setTheme(themeWithLand(2), 'reduced');
  expect(camera.snap).toBe(true);
  r.draw(world, 0.5, 0.25);
  expect(calls.filter((c) => !c.startsWith('save') && !c.startsWith('restore'))).toEqual([
    'setTransform 1,0,0,1,0,0',
    `fillRect ${css(rgb(2))}`,
    cam,
    'a alpha=0.5 motion=reduced land=2 t=0.75',
    'b alpha=0.5 motion=reduced land=2 t=0.75',
    'setTransform 2,0,0,2,0,0',
    'hud alpha=0.5 motion=reduced land=2 t=0.75',
  ]);

  calls.length = 0;
  r.dispose();
  r.draw(world, 0, 0.1);
  expect(calls.some((c) => /^(a|b|hud) /.test(c))).toBe(false);
});

test('the first frame of a new world (a replay seek) is drawn settled, as under reduced motion; the next is not', () => {
  const { canvas } = fakeCanvas();
  const seen: string[] = [];
  const r = createRenderer(canvas, {
    camera: new Camera({ w: 1000, h: 1000 }),
    theme: themeWithLand(1),
    motion: 'full',
    layers: { world: [() => (_ctx, _w, view) => void seen.push(view.motion)], screen: [] },
  });
  const other = structuredClone(world);
  r.draw(world, 0, 0); // the first world eases in as usual
  r.draw(world, 0, 0);
  r.draw(other, 0, 0);
  r.draw(other, 0, 0);
  expect(seen).toEqual(['full', 'full', 'reduced', 'full']);
  expect(r.view.motion).toBe('full');
});

test('render quality: no glow draws the theme without it, through theme changes, and heatOff reaches Pulse', () => {
  const { canvas } = fakeCanvas();
  const glows: number[] = [];
  const r = createRenderer(canvas, {
    camera: new Camera({ w: 1000, h: 1000 }),
    theme: { land: rgb(1), lineGlow: 0.3 } as CanvasTheme,
    motion: 'full',
    layers: { world: [() => (_c, _w, _v, theme) => void glows.push(theme.lineGlow)], screen: [] },
  });
  r.draw(world, 0, 0);
  r.setQuality({ glow: false, heat: false });
  r.draw(world, 0, 0);
  r.setTheme({ land: rgb(2), lineGlow: 0.5 } as CanvasTheme, 'full');
  r.draw(world, 0, 0);
  expect(r.view.pulse.heatOff).toBe(true);
  r.setQuality({ glow: true, heat: true });
  r.draw(world, 0, 0);
  expect(glows).toEqual([0.3, 0, 0, 0.5]);
  expect(r.view.pulse.heatOff).toBe(false);
});
