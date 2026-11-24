import { afterEach, describe, expect, test, vi } from 'vitest';
import { PULSE_GRID } from '@/content/balance';
import { PulseSampler } from '@/features/pulse/sampler';
import { makeWorld } from '@/sim/testing';
import { Camera } from '../camera';
import type { View } from '../renderer';
import type { CanvasTheme } from '../theme';
import { heatPixels, heatRamp, pulseHeat } from './pulse-heat';

const N = PULSE_GRID.w * PULSE_GRID.h;
const theme = (shown = true) =>
  ({
    info: { r: 0, g: 0, b: 255, a: 1 },
    warning: { r: 255, g: 200, b: 0, a: 1 },
    danger: { r: 255, g: 0, b: 0, a: 1 },
    heat: { low: 0.3, high: 0.45, shown },
    fade: 0.22,
  }) as CanvasTheme;

describe('heatRamp', () => {
  const ramp = heatRamp(theme());
  const at = (i: number) => Array.from(ramp.slice(i * 4, i * 4 + 4));

  test('transparent, then --info at the low alpha, then --danger at the cap', () => {
    expect(at(0)[3]).toBe(0);
    const [r, g, b, a] = at(85); // a third of the way
    expect([r, g, b]).toEqual([0, 0, 255]);
    expect(Math.abs(a! - 0.3 * 255)).toBeLessThanOrEqual(0.5);
    expect(at(255).slice(0, 3)).toEqual([255, 0, 0]);
    expect(Math.abs(at(255)[3]! - 0.45 * 255)).toBeLessThanOrEqual(0.5);
  });

  test('alpha only rises, and never past the cap', () => {
    for (let i = 1; i < 256; i++) {
      expect(at(i)[3]).toBeGreaterThanOrEqual(at(i - 1)[3]!);
      expect(at(i)[3]).toBeLessThanOrEqual(0.45 * 255 + 0.5);
    }
  });
});

describe('heatPixels', () => {
  const ramp = new Uint32Array(heatRamp(theme()).buffer);
  const run = (grid: Float32Array) => {
    const out = new Uint32Array(N);
    heatPixels(grid, ramp, out, new Float32Array(N), new Float32Array(N));
    return out;
  };

  test('an empty grid is all transparent', () => {
    expect(run(new Float32Array(N)).every((p) => p === ramp[0])).toBe(true);
  });

  test('one busy cell: hottest on it, cooling evenly with distance, nothing far away', () => {
    const grid = new Float32Array(N);
    const [x, y] = [20, 15];
    const cell = (dx: number, dy: number) => (y + dy) * PULSE_GRID.w + x + dx;
    grid[cell(0, 0)] = 7;
    const out = run(grid);
    const alpha = (dx: number, dy: number) => new Uint8Array(out.buffer, cell(dx, dy) * 4, 4)[3]!;
    expect(out[cell(0, 0)]).toBe(ramp[255]);
    expect(alpha(2, 0)).toBe(alpha(-2, 0));
    expect(alpha(0, 2)).toBe(alpha(0, -2));
    expect(alpha(1, 0)).toBeGreaterThan(alpha(2, 0));
    expect(alpha(2, 0)).toBeGreaterThan(alpha(3, 0));
    expect(alpha(4, 0)).toBe(0);
  });

  test('scaled to the busiest cell, so a quiet city still shows where it is busiest', () => {
    const grid = new Float32Array(N);
    grid[100] = 0.01;
    expect(run(grid)[100]).toBe(ramp[255]);
  });
});

describe('the heat layer', () => {
  afterEach(() => vi.unstubAllGlobals());

  function harness(shown = true) {
    const puts: number[] = [];
    let n = 0;
    const off = {
      width: 0,
      height: 0,
      getContext: () => ({
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: () => puts.push(n),
      }),
    };
    vi.stubGlobal('document', { createElement: () => off });
    const world = makeWorld();
    const sampler = new PulseSampler();
    const view = {
      camera: new Camera(world.city.bounds),
      dt: 0.05,
      pulse: { sampler, on: false, heat: null, load: true, flows: true },
    } as unknown as View;
    const draws: { alpha: number; rect: number[] }[] = [];
    const ctx = {
      globalAlpha: 1,
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
      drawImage(_img: unknown, ...rect: number[]) {
        draws.push({ alpha: ctx.globalAlpha, rect });
      },
    };
    const layer = pulseHeat();
    const t = theme(shown);
    const frame = () => {
      n++;
      sampler.update(world);
      layer(ctx as unknown as CanvasRenderingContext2D, world, view, t, 0);
      return draws.splice(0);
    };
    return { frame, view, world, sampler, puts, off };
  }

  test('draws nothing while Pulse is off', () => {
    const h = harness();
    for (let i = 0; i < 5; i++) expect(h.frame()).toEqual([]);
    expect(h.puts).toEqual([]);
  });

  test('fades in over --dur-fade, stretched over the city, and out again', () => {
    const h = harness();
    h.view.pulse.on = true;
    const [first] = h.frame();
    expect(first!.alpha).toBeCloseTo(0.05 / 0.22, 9);
    expect(first!.rect).toEqual([0, 0, h.world.city.bounds.w, h.world.city.bounds.h]);
    expect(h.off).toMatchObject({ width: PULSE_GRID.w, height: PULSE_GRID.h });
    for (let i = 0; i < 4; i++) h.frame();
    expect(h.frame()[0]!.alpha).toBe(1);
    h.view.pulse.on = false;
    const out = [1, 2, 3, 4, 5].map(() => h.frame()[0]?.alpha);
    expect(out.slice(0, 4).every((a, i) => a! < 1 && (i === 0 || a! < out[i - 1]!))).toBe(true);
    expect(out[4]).toBeUndefined();
  });

  test('the player’s own switch wins over the theme; High Contrast shows it only when turned on', () => {
    const h = harness(false);
    h.view.pulse.on = true;
    expect(h.frame()).toEqual([]);
    h.view.pulse.heat = true;
    expect(h.frame()).toHaveLength(1);
    const lit = harness(true);
    lit.view.pulse.on = true;
    lit.view.pulse.heat = false;
    expect(lit.frame()).toEqual([]);
  });

  test('rewrites its pixels only when the sampler has a new sample', () => {
    const h = harness();
    h.view.pulse.on = true;
    for (let i = 0; i < 10; i++) {
      h.frame();
      h.world.tick += 3; // 0.1 s a frame
    }
    expect(h.sampler.samples).toBe(2); // at ticks 0 and 15 (PULSE_SAMPLE_S)
    expect(h.puts).toHaveLength(h.sampler.samples);
  });
});
