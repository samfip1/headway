import { describe, expect, test } from 'vitest';
import { placeNear } from './place';

const VP = { width: 360, height: 640 };
const box = { width: 100, height: 40 };
const at = (x: number, y: number) => ({ x, y, width: 60, height: 30 });

describe('placeNear', () => {
  test('sits centred on the preferred side when it fits', () => {
    expect(placeNear(at(150, 300), box, 'top', VP)).toEqual({ x: 130, y: 252, side: 'top' });
    expect(placeNear(at(150, 300), box, 'bottom', VP)).toEqual({ x: 130, y: 338, side: 'bottom' });
    expect(placeNear(at(150, 300), box, 'left', VP)).toEqual({ x: 42, y: 295, side: 'left' });
    expect(placeNear(at(150, 300), box, 'right', VP)).toEqual({ x: 218, y: 295, side: 'right' });
  });

  test('flips to the opposite side near a viewport edge', () => {
    expect(placeNear(at(150, 20), box, 'top', VP).side).toBe('bottom');
    expect(placeNear(at(150, 590), box, 'bottom', VP).side).toBe('top');
    expect(placeNear(at(20, 300), box, 'left', VP).side).toBe('right');
    expect(placeNear(at(290, 300), box, 'right', VP).side).toBe('left');
  });

  test('keeps the side with more room when neither fits', () => {
    const tall = { width: 100, height: 400 };
    expect(placeNear(at(150, 200), tall, 'top', VP).side).toBe('bottom');
    expect(placeNear(at(150, 400), tall, 'bottom', VP).side).toBe('top');
  });

  test('clamps along the cross axis so nothing leaves a 360 px screen', () => {
    const wide = { width: 300, height: 40 };
    for (const ax of [0, 100, 300]) {
      const p = placeNear(at(ax, 300), wide, 'top', VP);
      expect(p.x).toBeGreaterThanOrEqual(8);
      expect(p.x + wide.width).toBeLessThanOrEqual(VP.width - 8);
    }
    const p = placeNear(at(150, 10), box, 'left', VP);
    expect(p.y).toBe(8);
  });
});
