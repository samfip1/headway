// The tide's land tint (TIDES-003): each part of the day's look, a crossfade either side of a turn that never jumps,
// and steps under reduced motion.
import { describe, expect, test } from 'vitest';
import type { CanvasTheme, Rgba } from '../theme';
import { BLEND, blendAt, tintAt } from './tide';

const DAY = 600; // turns at 90 (dawn → am), 210 (→ mid), 360 (→ pm), 480 (→ night)
const c = (r: number, a = 0.35): Rgba => ({ r, g: 0, b: 0, a });
const theme = {
  tide: { dawn: c(10), rush: c(20), night: c(30), glow: c(40, 0.2) },
} as unknown as CanvasTheme;
/** `c(r, a)`, to float precision. */
const near = (r: number, a = 0.35) => ({ r: expect.closeTo(r, 9), g: 0, b: 0, a: expect.closeTo(a, 9) });
const at = (x: number, motion: 'full' | 'reduced' = 'full') => tintAt(theme, blendAt(x, motion));

test('each part of the day, away from a turn', () => {
  expect(at(40)).toEqual(near(10)); // dawn
  expect(at(150)).toEqual(near(20)); // morning rush
  expect(at(285).a).toBe(0); // midday: none
  expect(at(420)).toEqual(near(20)); // evening rush
  expect(at(540)).toEqual(near(30)); // night
  expect(at(5 * DAY + 150).a).toBe(0); // Saturday: no rush
});

describe('a turn', () => {
  test('crossfades over BLEND ticks either side, halfway on the turn', () => {
    expect(at(90 - BLEND)).toEqual(near(10));
    expect(at(90)).toEqual(near(15)); // dawn into rush: half of each
    expect(at(90 + BLEND)).toEqual(near(20));
    expect(at(210).a).toBeCloseTo(0.175); // rush into none: the rush's colour, fading
    expect(at(210).r).toBe(20);
  });

  test('never jumps: a frame apart, the tint moves by a frame’s share of the fade', () => {
    for (let x = 0; x < 2 * DAY; x += 0.5) {
      const [p, q] = [at(x), at(x + 0.5)];
      expect(Math.abs(q.a - p.a), `${x}`).toBeLessThan(0.01);
      if (p.a && q.a) expect(Math.abs(q.r - p.r), `${x}`).toBeLessThan(0.2);
    }
  });

  test('steps under reduced motion', () => {
    expect(at(89.9, 'reduced')).toEqual(near(10));
    expect(at(90, 'reduced')).toEqual(near(20));
    expect(at(209, 'reduced')).toEqual(near(20));
    expect(at(210, 'reduced').a).toBe(0);
  });
});
