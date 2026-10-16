// The gesture recogniser (INPUT-001, tech spec §9): a pure reducer from pointer events to gestures, so every
// transition is unit-testable without a DOM. States: idle → pressed → dragging, and pinching with two pointers.
// Points are CSS pixels relative to the canvas.

export type PointerKind = 'mouse' | 'touch' | 'pen';

/** How far a press may wander, in CSS px, and still count as a tap. */
export const DRAG_THRESHOLD: Record<PointerKind, number> = { mouse: 6, pen: 6, touch: 10 };

interface Pt {
  id: number;
  x: number;
  y: number;
}

export type GestureState =
  | { t: 'idle' }
  | { t: 'pressed'; id: number; kind: PointerKind; x0: number; y0: number; x: number; y: number }
  | { t: 'dragging'; id: number; kind: PointerKind; x: number; y: number }
  | { t: 'pinching'; a: Pt; b: Pt };

export interface PointerInput {
  type: 'down' | 'move' | 'up' | 'cancel';
  id: number;
  kind: PointerKind;
  x: number;
  y: number;
}

export type Gesture =
  /** A pointer went down with nothing else active. */
  | { type: 'press'; x: number; y: number; kind: PointerKind }
  /** The press passed the threshold; (x0, y0) is where it went down. */
  | { type: 'dragStart'; x0: number; y0: number; kind: PointerKind }
  /** Movement since the last drag event (the first one is measured from the press, so nothing is lost). */
  | { type: 'drag'; x: number; y: number; dx: number; dy: number }
  /** Released before passing the threshold. */
  | { type: 'tap'; x: number; y: number }
  /** Released after dragging. */
  | { type: 'release'; x: number; y: number }
  /** Two-finger step: the midpoint moved by (dx, dy) to (cx, cy), and the spread changed by `scale`. */
  | { type: 'pinch'; cx: number; cy: number; dx: number; dy: number; scale: number }
  /** Whatever the single pointer was doing is abandoned (a second finger, or pointercancel). */
  | { type: 'cancel' };

export const IDLE: GestureState = { t: 'idle' };

const mid = (a: Pt, b: Pt) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

export function step(s: GestureState, e: PointerInput): [GestureState, Gesture[]] {
  const p = { id: e.id, x: e.x, y: e.y };
  switch (s.t) {
    case 'idle':
      // Only a fresh press starts anything. Leftover moves and ups (the finger still down after a pinch) are ignored.
      return e.type === 'down'
        ? [
            { t: 'pressed', id: e.id, kind: e.kind, x0: e.x, y0: e.y, x: e.x, y: e.y },
            [{ type: 'press', x: e.x, y: e.y, kind: e.kind }],
          ]
        : [s, []];

    case 'pressed':
    case 'dragging': {
      if (e.type === 'down') {
        if (e.kind !== 'touch') return [s, []];
        return [{ t: 'pinching', a: { id: s.id, x: s.x, y: s.y }, b: p }, [{ type: 'cancel' }]];
      }
      if (e.id !== s.id) return [s, []];
      if (e.type === 'cancel') return [IDLE, [{ type: 'cancel' }]];
      if (s.t === 'pressed') {
        if (e.type === 'up') return [IDLE, [{ type: 'tap', x: s.x0, y: s.y0 }]];
        if (Math.hypot(e.x - s.x0, e.y - s.y0) <= DRAG_THRESHOLD[s.kind])
          return [{ ...s, x: e.x, y: e.y }, []];
        return [
          { t: 'dragging', id: s.id, kind: s.kind, x: e.x, y: e.y },
          [
            { type: 'dragStart', x0: s.x0, y0: s.y0, kind: s.kind },
            { type: 'drag', x: e.x, y: e.y, dx: e.x - s.x0, dy: e.y - s.y0 },
          ],
        ];
      }
      if (e.type === 'up') return [IDLE, [{ type: 'release', x: e.x, y: e.y }]];
      return [{ ...s, x: e.x, y: e.y }, [{ type: 'drag', x: e.x, y: e.y, dx: e.x - s.x, dy: e.y - s.y }]];
    }

    case 'pinching': {
      const which = e.id === s.a.id ? 'a' : e.id === s.b.id ? 'b' : null;
      if (!which) return [s, []]; // a third finger
      if (e.type === 'up' || e.type === 'cancel') return [IDLE, []];
      if (e.type !== 'move') return [s, []];
      const next = { ...s, [which]: p };
      const m0 = mid(s.a, s.b);
      const m1 = mid(next.a, next.b);
      const d0 = dist(s.a, s.b);
      const scale = d0 > 0 ? dist(next.a, next.b) / d0 : 1;
      return [next, [{ type: 'pinch', cx: m1.x, cy: m1.y, dx: m1.x - m0.x, dy: m1.y - m0.y, scale }]];
    }
  }
}
