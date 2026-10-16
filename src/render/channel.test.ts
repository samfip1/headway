import { describe, expect, test } from 'vitest';
import { float, seedStreams } from '@/sim/rng';
import { Channel, ChannelMap } from './channel';

describe('Channel', () => {
  test.each([6, 10, 14, 18])(
    'k=%i is within 1 %% of its target after 5/k seconds, at any frame rate',
    (k) => {
      const rng = seedStreams(k).map;
      for (const frames of ['60 Hz', '120 Hz', 'jittery']) {
        const c = new Channel(0, k);
        c.target = 100;
        let t = 0;
        while (t < 5 / k) {
          const dt = frames === '60 Hz' ? 1 / 60 : frames === '120 Hz' ? 1 / 120 : 0.002 + 0.05 * float(rng);
          const step = Math.min(dt, 5 / k - t);
          c.step(step, 'full');
          t += step;
        }
        expect(Math.abs(100 - c.value), frames).toBeLessThan(1);
        expect(c.value, frames).toBeLessThan(100); // it chases, it doesn't overshoot
      }
    },
  );

  test('it eases: one frame covers only part of the way', () => {
    const c = new Channel(0, 14);
    c.target = 1;
    expect(c.step(1 / 60, 'full')).toBeCloseTo(1 - Math.exp(-14 / 60), 12);
  });

  test('reduced motion lands on the target at once', () => {
    const c = new Channel(0, 14);
    c.target = 1;
    expect(c.step(1 / 60, 'reduced')).toBe(1);
    expect(c.step(0, 'reduced')).toBe(1);
  });
});

describe('ChannelMap', () => {
  test('makes a channel per id on first get, and keeps it', () => {
    const m = new ChannelMap<number>(14, 0.5);
    const a = m.get(1);
    expect(a.value).toBe(0.5);
    expect(a.k).toBe(14);
    expect(m.get(1)).toBe(a);
    expect(m.get(2)).not.toBe(a);
  });

  test('a sweep drops the channels whose ids were not asked for since the last sweep', () => {
    const m = new ChannelMap<number>(14);
    for (const id of [1, 2, 3]) m.get(id).target = id;
    m.sweep();
    expect(m.size).toBe(3);
    const kept = m.get(1);
    m.get(3);
    m.sweep(); // 2 is gone
    expect(m.size).toBe(2);
    expect(m.get(1)).toBe(kept);
    m.get(3);
    expect(m.get(2).target).toBe(0); // a fresh one
    m.sweep();
    m.sweep(); // nothing asked for in between
    expect(m.size).toBe(0);
  });
});
