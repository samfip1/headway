import { describe, expect, test } from 'vitest';
import { PULSE_WAIT_FULL_S, TICK_HZ } from '@/content/balance';
import { PulseSampler } from '@/features/pulse/sampler';
import { makeWorld } from '@/sim/testing';
import type { World } from '@/sim/types';
import { Camera } from '../camera';
import type { View } from '../renderer';
import type { CanvasTheme } from '../theme';
import { pulseBadges, ringRadius } from './pulse-badges';
import { STATION_SIZE } from './stations';

const theme = {
  'text-1': { r: 255, g: 255, b: 255, a: 1 },
  'text-2': { r: 200, g: 200, b: 200, a: 1 },
  land: { r: 0, g: 0, b: 0, a: 1 },
  info: { r: 0, g: 0, b: 255, a: 1 },
  fade: 0.22,
} as unknown as CanvasTheme;

/**
 * Four stations in a row with passengers waiting: `queues[i]` passengers born `ages[i]` seconds ago, and crowding
 * timers `crowds[i]`. The sampler measures it once, so its stress ranking is age × timer.
 */
function city(queues: number[], ages: number[], crowds: number[]) {
  const w = makeWorld({
    stations: queues.map((_, i) => ['res', 100 + 200 * i, 300] as ['res', number, number]),
  });
  w.tick = 200 * TICK_HZ;
  w.stations.forEach((s, i) => {
    s.crowd = crowds[i]!;
    for (let k = 0; k < queues[i]!; k++)
      s.waiting.push({ id: w.nextId++, dest: 'off', origin: s.id, bornTick: w.tick - ages[i]! * TICK_HZ });
  });
  const sampler = new PulseSampler();
  sampler.update(w);
  return { w, sampler };
}

type Arc = {
  x: number;
  y: number;
  r: number;
  a0: number;
  a1: number;
  style: string;
  fill: boolean;
  alpha: number;
};

function harness(world: World, sampler: PulseSampler, zoom = 1) {
  const camera = new Camera(world.city.bounds);
  camera.resize(world.city.bounds.w * zoom, world.city.bounds.h * zoom);
  camera.zoom = zoom;
  const view = {
    camera,
    dt: 1,
    motion: 'reduced',
    pulse: { sampler, on: false, heat: null, load: true, flows: true },
  } as unknown as View;
  let arcs: Arc[] = [];
  let texts: { s: string; x: number; y: number }[] = [];
  let last: Omit<Arc, 'style' | 'fill' | 'alpha'> | null = null;
  const ctx = {
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    beginPath: () => (last = null),
    arc: (x: number, y: number, r: number, a0: number, a1: number) => (last = { x, y, r, a0, a1 }),
    moveTo() {},
    lineTo() {},
    closePath() {},
    fill() {
      if (last) arcs.push({ ...last, style: this.fillStyle, fill: true, alpha: this.globalAlpha });
    },
    stroke() {
      if (last) arcs.push({ ...last, style: this.strokeStyle, fill: false, alpha: this.globalAlpha });
    },
    fillText: (s: string, x: number, y: number) => texts.push({ s, x, y }),
  };
  const draw = pulseBadges();
  return {
    view,
    frame() {
      arcs = [];
      texts = [];
      draw(ctx as unknown as CanvasRenderingContext2D, world, view, theme, 0);
      return { arcs, texts };
    },
  };
}

describe('Pulse badges', () => {
  test('nothing is drawn while Pulse is off', () => {
    const { w, sampler } = city([3, 2, 5, 1], [10, 20, 30, 40], [0.5, 0, 0.9, 0.2]);
    const h = harness(w, sampler);
    expect(h.frame()).toEqual({ arcs: [], texts: [] });
  });

  test('the bottleneck rings and their numbers 1–3 go on the stations the sampler ranks, in its order', () => {
    // stress = age × timer: station 2 scores 27, station 3 8, station 0 5; station 1's timer isn't running
    const { w, sampler } = city([3, 2, 5, 1], [10, 20, 30, 40], [0.5, 0, 0.9, 0.2]);
    const order = [...sampler.stressed];
    expect(order).toEqual([w.stations[2]!.id, w.stations[3]!.id, w.stations[0]!.id]);
    const h = harness(w, sampler);
    h.view.pulse.on = true;
    const { texts, arcs } = h.frame();
    order.forEach((id, rank) => {
      const s = w.stations.find((x) => x.id === id)!;
      const r = ringRadius(s, STATION_SIZE);
      const tag = texts.find((t) => Math.abs(t.x - (s.pos.x - r * Math.SQRT1_2)) < 1e-6);
      expect(tag?.s).toBe(String(rank + 1));
      const ring = arcs.filter((a) => a.x === s.pos.x && a.y === s.pos.y);
      expect(ring.map((a) => a.r)).toEqual([r]);
    });
    expect(arcs.some((a) => a.x === w.stations[1]!.pos.x && a.y === w.stations[1]!.pos.y)).toBe(false);
  });

  test('each waiting station shows its count, with an arc as long as its mean wait over a minute', () => {
    const half = PULSE_WAIT_FULL_S / 2;
    const { w, sampler } = city([3, 12, 0, 1], [half, 2 * PULSE_WAIT_FULL_S, 0, 0], [0, 0, 0, 0]);
    const h = harness(w, sampler);
    h.view.pulse.on = true;
    const { texts, arcs } = h.frame();
    const top = -Math.PI / 2;
    const sweep = (i: number) => {
      const s = w.stations[i]!;
      const a = arcs.find((a) => a.x === s.pos.x && a.y < s.pos.y && !a.fill && a.a0 === top);
      return a ? (a.a1 - a.a0) / (2 * Math.PI) : 0;
    };
    expect(texts.map((t) => t.s)).toEqual(['3', '12', '1']); // none for the empty station
    expect(sweep(0)).toBeCloseTo(0.5);
    expect(sweep(1)).toBe(1); // a full circle at most
    expect(sweep(3)).toBe(0); // just arrived
    for (const t of texts) expect(t.y).toBeLessThan(300); // above the stations
  });

  test('zoomed out to where queues are counts, the wait badges go and only the rings stay', () => {
    const { w, sampler } = city([3, 2, 5, 1], [10, 20, 30, 40], [0.5, 0, 0.9, 0.2]);
    const h = harness(w, sampler, 0.4);
    h.view.pulse.on = true;
    const { texts, arcs } = h.frame();
    expect(texts.map((t) => t.s)).toEqual(['3', '1', '2']); // the tags of stations 0, 2 and 3, in draw order
    expect(arcs.filter((a) => a.y !== 300)).toEqual([]); // the rings, and no badges
  });

  test('it fades in and out over --dur-fade', () => {
    const { w, sampler } = city([3, 0, 0, 0], [30, 0, 0, 0], [0, 0, 0, 0]);
    const h = harness(w, sampler);
    const alpha = () => h.frame().arcs[0]?.alpha ?? 0;
    h.view.dt = 0.11; // half the fade
    h.view.pulse.on = true;
    expect([alpha(), alpha(), alpha()]).toEqual([0.5, 1, 1]);
    h.view.pulse.on = false;
    expect([alpha(), alpha()]).toEqual([0.5, 0]);
  });
});
