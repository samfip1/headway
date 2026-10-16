// The DOM side of input (INPUT-001, tech spec §9): pointer, wheel and Safari gesture events on the canvas are fed
// through the gesture reducer, and the gestures go to the tools or to pan/zoom.
//
// A press is offered to each tool in order with what it hit; the first tool that takes it owns the gesture and
// gets its moves and release. A press no tool takes pans the map once it becomes a drag. Two fingers always
// pinch-zoom and pan, cancelling whatever the first finger was doing. The camera is `held` while any pointer is
// down, so auto-fit never fights the player.
import type { Camera } from '@/render/camera';
import type { Vec } from '@/sim/types';
import { IDLE, step, type Gesture, type GestureState, type PointerKind } from './gestures';

export interface PointerInfo<H> {
  screen: Vec;
  world: Vec;
  kind: PointerKind;
  /** What the press landed on (from `hitTest` at the press point). */
  hit: H | null;
  /** On `onUp`: released without passing the drag threshold. */
  tap: boolean;
}

export interface Tool<H> {
  /** Offered every press; return true to own the gesture. */
  onDown(p: PointerInfo<H>): boolean;
  onMove(p: PointerInfo<H>): void;
  onUp(p: PointerInfo<H>): void;
  onCancel(): void;
}

export interface InputOptions<H> {
  camera: Camera;
  /** What is under a world point, or null for empty map (INPUT-002). `kind` picks the touch or fine radius. */
  hitTest: (world: Vec, kind: PointerKind) => H | null;
  tools: readonly Tool<H>[];
  /** What a hovering mouse or pen is over, and the world point (null when it leaves the canvas). Not for touch. */
  onHover?: (hit: H | null, at?: Vec) => void;
}

/** Wheel zoom per pixel of delta; a trackpad pinch arrives as a ctrl+wheel with small deltas, so it is faster. */
const WHEEL_ZOOM = 0.0015;
const PINCH_WHEEL_ZOOM = 0.01;
const LINE_PX = 16; // deltaMode 1 (Firefox with a mouse wheel) is in lines

/** Safari's non-standard trackpad pinch event. */
type SafariGesture = Event & { scale: number; clientX: number; clientY: number };

export function attachInput<H>(
  canvas: HTMLCanvasElement,
  { camera, hitTest, tools, onHover }: InputOptions<H>,
): () => void {
  let state: GestureState = IDLE;
  let owner: Tool<H> | null = null;
  let hit: H | null = null;
  let kind: PointerKind = 'mouse';
  const down = new Set<number>();

  const local = (e: { clientX: number; clientY: number }) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const info = (x: number, y: number, tap = false): PointerInfo<H> => {
    const screen = { x, y };
    return { screen, world: camera.screenToWorld(screen, { x: 0, y: 0 }), kind, hit, tap };
  };

  const apply = (g: Gesture) => {
    switch (g.type) {
      case 'press': {
        kind = g.kind;
        const p = info(g.x, g.y);
        hit = hitTest(p.world, kind);
        p.hit = hit;
        owner = tools.find((t) => t.onDown(p)) ?? null;
        return;
      }
      case 'dragStart':
        return;
      case 'drag':
        if (owner) owner.onMove(info(g.x, g.y));
        else camera.panBy(g.dx, g.dy);
        return;
      case 'tap':
      case 'release':
        owner?.onUp(info(g.x, g.y, g.type === 'tap'));
        owner = null;
        return;
      case 'cancel':
        owner?.onCancel();
        owner = null;
        return;
      case 'pinch':
        camera.panBy(g.dx, g.dy); // the world point under the old midpoint follows the fingers…
        camera.zoomAt(g.cx, g.cy, g.scale); // …and stays put while they spread
        return;
    }
  };

  const feed = (type: 'down' | 'move' | 'up' | 'cancel', e: PointerEvent) => {
    const { x, y } = local(e);
    const [next, gestures] = step(state, { type, id: e.pointerId, kind: e.pointerType as PointerKind, x, y });
    state = next;
    gestures.forEach(apply);
    camera.held = down.size > 0;
  };

  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault(); // no text selection or focus change from a drag on the map
    canvas.setPointerCapture(e.pointerId);
    down.add(e.pointerId);
    feed('down', e);
  };
  const hover = (x: number, y: number, k: PointerKind) => {
    if (!onHover || down.size) return;
    const at = camera.screenToWorld({ x, y }, { x: 0, y: 0 });
    onHover(hitTest(at, k), at);
  };
  const onMove = (e: PointerEvent) => {
    if (down.has(e.pointerId)) feed('move', e);
    else if (e.pointerType !== 'touch') {
      const { x, y } = local(e);
      hover(x, y, e.pointerType as PointerKind);
    }
  };
  const onLeave = () => onHover?.(null);
  const onUp = (e: PointerEvent) => {
    if (!down.delete(e.pointerId)) return;
    feed('up', e);
  };
  const onCancel = (e: PointerEvent) => {
    if (!down.delete(e.pointerId)) return;
    feed('cancel', e);
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault(); // no page scroll, and no browser zoom on ctrl+wheel
    const { x, y } = local(e);
    const delta = e.deltaMode === 1 ? e.deltaY * LINE_PX : e.deltaY;
    camera.zoomAt(x, y, Math.exp(-delta * (e.ctrlKey ? PINCH_WHEEL_ZOOM : WHEEL_ZOOM)));
    hover(x, y, 'mouse'); // the map moved under a still pointer
  };

  // Safari reports trackpad pinches as gesture events, with a scale relative to the gesture's start.
  let gestureScale = 1;
  const onGestureStart = (e: Event) => {
    e.preventDefault();
    gestureScale = 1;
  };
  const onGestureChange = (e: Event) => {
    e.preventDefault();
    const g = e as SafariGesture;
    const { x, y } = local(g);
    camera.zoomAt(x, y, g.scale / gestureScale);
    gestureScale = g.scale;
  };

  const listeners: [string, EventListener, AddEventListenerOptions?][] = [
    ['pointerdown', onDown as EventListener],
    ['pointermove', onMove as EventListener],
    ['pointerup', onUp as EventListener],
    ['pointercancel', onCancel as EventListener],
    ['lostpointercapture', onCancel as EventListener],
    ['pointerleave', onLeave],
    ['wheel', onWheel as EventListener, { passive: false }],
    ['gesturestart', onGestureStart, { passive: false }],
    ['gesturechange', onGestureChange, { passive: false }],
  ];
  for (const [type, fn, opts] of listeners) canvas.addEventListener(type, fn, opts);
  return () => {
    for (const [type, fn] of listeners) canvas.removeEventListener(type, fn);
    if (state.t !== 'idle') apply({ type: 'cancel' });
    onHover?.(null);
    camera.held = false;
  };
}
