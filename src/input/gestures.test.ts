import { describe, expect, test } from 'vitest';
import { IDLE, step, type Gesture, type GestureState, type PointerInput, type PointerKind } from './gestures';

/** Runs a sequence of inputs from idle; returns the final state and every gesture emitted. */
function run(inputs: PointerInput[], from: GestureState = IDLE): [GestureState, Gesture[]] {
  let s = from;
  const out: Gesture[] = [];
  for (const e of inputs) {
    const [next, g] = step(s, e);
    s = next;
    out.push(...g);
  }
  return [s, out];
}
const ev = (
  type: PointerInput['type'],
  x: number,
  y: number,
  id = 1,
  kind: PointerKind = 'mouse',
): PointerInput => ({
  type,
  id,
  kind,
  x,
  y,
});
const types = (g: Gesture[]) => g.map((x) => x.type);

describe('gesture reducer', () => {
  test('press then release in place is a tap at the press point', () => {
    const [s, g] = run([ev('down', 100, 100), ev('move', 103, 104), ev('up', 103, 104)]);
    expect(s).toEqual(IDLE);
    expect(g).toEqual([
      { type: 'press', x: 100, y: 100, kind: 'mouse' },
      { type: 'tap', x: 100, y: 100 },
    ]);
  });

  test('mouse drags past 6 px; the first drag step is measured from the press, so nothing is lost', () => {
    const [s, g] = run([
      ev('down', 100, 100),
      ev('move', 106, 100),
      ev('move', 107, 100),
      ev('move', 110, 104),
    ]);
    expect(s.t).toBe('dragging');
    expect(types(g)).toEqual(['press', 'dragStart', 'drag', 'drag']);
    const drags = g.filter((x) => x.type === 'drag');
    expect(drags.reduce((a, d) => a + d.dx, 0)).toBe(10);
    expect(drags.reduce((a, d) => a + d.dy, 0)).toBe(4);
    const [end, g2] = step(s, ev('up', 110, 104));
    expect(end).toEqual(IDLE);
    expect(g2).toEqual([{ type: 'release', x: 110, y: 104 }]);
  });

  test('touch needs 10 px before it drags; pen needs 6', () => {
    expect(types(run([ev('down', 0, 0, 1, 'touch'), ev('move', 9, 0, 1, 'touch')])[1])).toEqual(['press']);
    expect(types(run([ev('down', 0, 0, 1, 'touch'), ev('move', 11, 0, 1, 'touch')])[1])).toContain(
      'dragStart',
    );
    expect(types(run([ev('down', 0, 0, 1, 'pen'), ev('move', 7, 0, 1, 'pen')])[1])).toContain('dragStart');
  });

  test('a second finger cancels the press and starts a pinch from where the first finger is now', () => {
    const [s, g] = run([
      ev('down', 100, 100, 1, 'touch'),
      ev('move', 104, 100, 1, 'touch'),
      ev('down', 200, 100, 2, 'touch'),
    ]);
    expect(types(g)).toEqual(['press', 'cancel']);
    expect(s).toEqual({ t: 'pinching', a: { id: 1, x: 104, y: 100 }, b: { id: 2, x: 200, y: 100 } });
  });

  test('pinching reports midpoint movement and spread ratio', () => {
    const pinch: GestureState = { t: 'pinching', a: { id: 1, x: 100, y: 100 }, b: { id: 2, x: 200, y: 100 } };
    const [s, g] = step(pinch, ev('move', 300, 100, 2, 'touch'));
    expect(g).toEqual([{ type: 'pinch', cx: 200, cy: 100, dx: 50, dy: 0, scale: 2 }]);
    expect(s).toEqual({ t: 'pinching', a: { id: 1, x: 100, y: 100 }, b: { id: 2, x: 300, y: 100 } });
  });

  test('lifting one pinch finger ends it; the other finger is then ignored until a new press', () => {
    const pinch: GestureState = { t: 'pinching', a: { id: 1, x: 100, y: 100 }, b: { id: 2, x: 200, y: 100 } };
    const [s, g] = run(
      [ev('up', 200, 100, 2, 'touch'), ev('move', 150, 150, 1, 'touch'), ev('up', 150, 150, 1, 'touch')],
      pinch,
    );
    expect(s).toEqual(IDLE);
    expect(g).toEqual([]);
  });

  test('a third finger changes nothing', () => {
    const pinch: GestureState = { t: 'pinching', a: { id: 1, x: 0, y: 0 }, b: { id: 2, x: 10, y: 0 } };
    expect(run([ev('down', 50, 50, 3, 'touch'), ev('move', 60, 60, 3, 'touch')], pinch)).toEqual([pinch, []]);
  });

  test('pointercancel abandons a press or a drag', () => {
    expect(run([ev('down', 0, 0), ev('cancel', 0, 0)])).toEqual([
      IDLE,
      [{ type: 'press', x: 0, y: 0, kind: 'mouse' }, { type: 'cancel' }],
    ]);
    const [s, g] = run([ev('down', 0, 0), ev('move', 20, 0), ev('cancel', 20, 0)]);
    expect(s).toEqual(IDLE);
    expect(g.at(-1)).toEqual({ type: 'cancel' });
    const pinch: GestureState = { t: 'pinching', a: { id: 1, x: 0, y: 0 }, b: { id: 2, x: 10, y: 0 } };
    expect(step(pinch, ev('cancel', 0, 0, 1, 'touch'))).toEqual([IDLE, []]);
  });

  test('a second mouse or pen press does not pinch, and other pointers do not move the drag', () => {
    const [s] = run([ev('down', 0, 0, 1), ev('move', 20, 0, 1)]);
    expect(run([ev('down', 5, 5, 2, 'pen')], s)).toEqual([s, []]);
    expect(run([ev('move', 90, 90, 7)], s)).toEqual([s, []]);
    expect(run([ev('up', 90, 90, 7)], s)).toEqual([s, []]);
  });

  test('stray moves and ups while idle do nothing', () => {
    expect(run([ev('move', 1, 1), ev('up', 1, 1), ev('cancel', 1, 1)])).toEqual([IDLE, []]);
  });
});
