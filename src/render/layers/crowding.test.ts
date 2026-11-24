import { describe, expect, test } from 'vitest';
import { CROWD_PULSE_S } from '@/content/balance';
import { makeWorld } from '@/sim/testing';
import { Camera } from '../camera';
import type { Motion, View } from '../renderer';
import type { CanvasTheme } from '../theme';
import { crowdReach, crowding, crowdTone, pulse } from './crowding';
import { STATION_SIZE, stationReach } from './stations';

const c = { r: 255, g: 255, b: 255, a: 1 };
const theme = new Proxy({}, { get: (_, k) => (k === 'lineGlow' ? 0.14 : c) }) as CanvasTheme;
const TOP = -Math.PI / 2;

/** One station at `crowd`; returns each stroked arc: radius, start, end, width and alpha. */
function arcs(crowd: number, motion: Motion = 'full', t = 0, th = theme) {
  const w = makeWorld({ stations: [['res', 500, 500]] });
  w.stations[0]!.crowd = crowd;
  const camera = new Camera(w.city.bounds);
  camera.resize(1000, 1000);
  const out: { r: number; a0: number; a1: number; width: number; alpha: number }[] = [];
  let last = { r: 0, a0: 0, a1: 0 };
  const ctx = {
    globalAlpha: 1,
    lineWidth: 1,
    beginPath() {},
    arc: (_x: number, _y: number, r: number, a0: number, a1: number) => (last = { r, a0, a1 }),
    stroke() {
      out.push({ ...last, width: ctx.lineWidth, alpha: ctx.globalAlpha });
    },
  };
  crowding()(ctx as unknown as CanvasRenderingContext2D, w, { camera, motion } as View, th, t);
  return { arcs: out, station: w.stations[0]! };
}

describe('crowding arcs', () => {
  test('nothing while the timer is empty', () => {
    expect(arcs(0).arcs).toEqual([]);
  });

  test('a track, then an arc from 12 o’clock clockwise as long as the timer', () => {
    for (const crowd of [0.25, 0.5, 0.8, 1]) {
      const { arcs: a } = arcs(crowd, 'full', CROWD_PULSE_S.calm / 2);
      const track = a[0]!;
      const arc = a.at(-1)!;
      expect(track.a1 - track.a0).toBeCloseTo(2 * Math.PI, 9);
      expect(arc.a0).toBe(TOP);
      expect(arc.a1).toBeCloseTo(TOP + 2 * Math.PI * crowd, 9);
      expect(arc.width).toBe(crowd >= 0.8 ? 5 : 3);
    }
  });

  test('sits outside the station, and the queue starts past it', () => {
    const { arcs: a, station } = arcs(0.5);
    const arc = a.at(-1)!;
    expect(arc.r - arc.width / 2).toBeGreaterThan(stationReach(station, STATION_SIZE));
    expect(crowdReach(station, STATION_SIZE)).toBeGreaterThanOrEqual(arc.r + 5 / 2);
    station.crowd = 0;
    expect(crowdReach(station, STATION_SIZE)).toBe(stationReach(station, STATION_SIZE));
  });

  test('a glow that pulses, faster past 80 %; reduced motion swaps it for a still second ring', () => {
    const glow = arcs(0.5, 'full', CROWD_PULSE_S.calm / 2).arcs[1]!;
    expect(glow.alpha).toBeGreaterThan(0.3);
    expect(arcs(0.5, 'full', CROWD_PULSE_S.calm).arcs[1]!.alpha).toBeCloseTo(0, 9);
    expect(pulse(0.9, CROWD_PULSE_S.danger / 2)).toBeCloseTo(1, 9);
    expect(pulse(0.5, CROWD_PULSE_S.danger / 2)).toBeLessThan(0.5);

    const still = arcs(0.8, 'reduced', CROWD_PULSE_S.calm / 4).arcs;
    expect(still).toHaveLength(3); // track, second ring, arc
    const [, ring, arc] = still;
    expect(ring!.alpha).toBe(1);
    expect(ring!.r).toBeGreaterThan(arc!.r + arc!.width / 2);
    expect(ring!.a1).toBeCloseTo(arc!.a1, 9);

    // A theme with no glow (High Contrast) draws the still ring too, motion or not (A11Y-002)
    const noGlow = new Proxy({}, { get: (_, k) => (k === 'lineGlow' ? 0 : c) }) as CanvasTheme;
    expect(arcs(0.8, 'full', CROWD_PULSE_S.calm / 4, noGlow).arcs.map((a) => a.alpha)).toEqual([1, 1, 1]);
  });

  test('tone follows the alert chip: text-2, warning from 50 %, danger from 80 %', () => {
    expect([0.2, 0.5, 0.79, 0.8, 1].map(crowdTone)).toEqual([
      'text-2',
      'warning',
      'warning',
      'danger',
      'danger',
    ]);
  });
});
