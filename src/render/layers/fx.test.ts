import { describe, expect, test } from 'vitest';
import { FX_S } from '@/content/balance';
import { makeWorld } from '@/sim/testing';
import type { SimEvent } from '@/sim/types';
import { Camera } from '../camera';
import type { Motion, View } from '../renderer';
import type { CanvasTheme } from '../theme';
import { fx, Pool } from './fx';

describe('Pool', () => {
  test('hands out up to its cap, then nothing, without making new particles', () => {
    const pool = new Pool(3);
    const made = [pool.add(), pool.add(), pool.add()];
    expect(made.every((p) => p !== null)).toBe(true);
    expect(pool.add()).toBeNull();
    expect(new Set([...pool.items, ...made]).size).toBe(3);
  });

  test('age retires particles past their life and keeps the rest, in place of the gaps', () => {
    const pool = new Pool(4);
    for (const t of [0.3, 0, 0.3, 0]) pool.add()!.t = t;
    pool.age(0.15, 0.4);
    expect(pool.n).toBe(2);
    expect(pool.items.slice(0, 2).map((p) => p.t)).toEqual([0.15, 0.15]);
    expect(pool.add()!.t).toBe(0); // a retired one, reused
  });
});

describe('delivery sparkle', () => {
  function harness(motion: Motion) {
    const w = makeWorld({ stations: [['res', 100, 100]] });
    let strokes = 0;
    let dots = 0;
    const ctx = {
      globalAlpha: 1,
      strokeStyle: '',
      fillStyle: '',
      lineWidth: 1,
      lineCap: '',
      beginPath() {},
      moveTo() {},
      lineTo() {},
      arc() {},
      stroke: () => strokes++,
      fill: () => dots++,
    };
    const view = {
      camera: new Camera({ w: 1000, h: 1000 }),
      dt: 1 / 60,
      motion,
      events: [],
    } as unknown as View;
    const theme = {
      'text-1': { r: 0, g: 0, b: 0, a: 1 },
      'text-2': { r: 80, g: 80, b: 80, a: 1 },
    } as unknown as CanvasTheme;
    const draw = fx();
    const delivered = { tick: 0, e: 'delivered', station: w.stations[0]!.id, n: 2, line: 1 } as SimEvent;
    const frame = (events: SimEvent[] = [delivered]) => {
      strokes = dots = 0;
      view.events = events;
      draw(ctx as unknown as CanvasRenderingContext2D, w, view, theme, 0);
      return { strokes, dots, alpha: ctx.globalAlpha };
    };
    frame.gaveUp = (n: number) => frame([{ tick: 0, e: 'gaveUp', station: w.stations[0]!.id, n }]);
    return frame;
  }

  test('a delivery bursts at the station and fades over 0.4 s', () => {
    const frame = harness('full');
    const first = frame();
    expect(first.strokes).toBe(1);
    const alphas = [first.alpha];
    for (let i = 1; i < FX_S.sparkle * 60 - 1; i++) alphas.push(frame([]).alpha);
    expect(alphas.every((a, i) => i === 0 || a < alphas[i - 1]!)).toBe(true);
    frame([]);
    expect(frame([]).strokes).toBe(0);
  });

  test('none under reduced motion', () => {
    expect(harness('reduced')().strokes).toBe(0);
    expect(harness('reduced').gaveUp(3).dots).toBe(0);
  });

  test('passengers giving up: a dot each, at most 5, fading out over FX_S.gaveUp', () => {
    const frame = harness('full');
    expect(frame.gaveUp(3).dots).toBe(3);
    expect(frame.gaveUp(40).dots).toBe(3 + 5);
    const life = FX_S.gaveUp * 60; // in frames; checked a frame either side, clear of float rounding
    for (let i = 3; i < life - 1; i++) frame([]);
    expect(frame([]).dots).toBe(3 + 5);
    frame([]);
    frame([]);
    expect(frame([]).dots).toBe(0);
  });
});
