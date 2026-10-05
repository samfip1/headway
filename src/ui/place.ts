// Placement for tooltips and popovers (UI-004): put a box beside its anchor on the preferred side, flip to the
// opposite side when it doesn't fit there, and clamp it inside the viewport. Pure maths plus a DOM wrapper.

export type Side = 'top' | 'bottom' | 'left' | 'right';
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

/** Top-left corner for a `size` box next to `anchor`, `gap` away, kept `margin` inside the viewport. */
export function placeNear(
  anchor: Rect,
  size: { width: number; height: number },
  side: Side,
  viewport: { width: number; height: number },
  gap = 8,
  margin = 8,
): { x: number; y: number; side: Side } {
  const room: Record<Side, number> = {
    top: anchor.y - margin,
    bottom: viewport.height - (anchor.y + anchor.height) - margin,
    left: anchor.x - margin,
    right: viewport.width - (anchor.x + anchor.width) - margin,
  };
  const need = (s: Side) => (s === 'top' || s === 'bottom' ? size.height : size.width) + gap;
  // Flip only when the other side has the room; if neither does, keep the one with more.
  const flip = OPPOSITE[side];
  const final =
    room[side] >= need(side) ? side : room[flip] >= need(flip) || room[flip] > room[side] ? flip : side;

  const clamp = (v: number, len: number, max: number) => Math.min(Math.max(v, margin), max - len - margin);
  if (final === 'top' || final === 'bottom') {
    const x = clamp(anchor.x + (anchor.width - size.width) / 2, size.width, viewport.width);
    const y = final === 'top' ? anchor.y - gap - size.height : anchor.y + anchor.height + gap;
    return { x, y: clamp(y, size.height, viewport.height), side: final };
  }
  const y = clamp(anchor.y + (anchor.height - size.height) / 2, size.height, viewport.height);
  const x = final === 'left' ? anchor.x - gap - size.width : anchor.x + anchor.width + gap;
  return { x: clamp(x, size.width, viewport.width), y, side: final };
}

/** Positions a fixed-position element (a popover in the top layer) beside `anchor`. */
export function positionNear(anchor: Element, el: HTMLElement, side: Side) {
  const viewport = document.documentElement;
  const p = placeNear(
    anchor.getBoundingClientRect(),
    { width: el.offsetWidth, height: el.offsetHeight },
    side,
    { width: viewport.clientWidth, height: viewport.clientHeight },
  );
  el.style.left = `${p.x}px`;
  el.style.top = `${p.y}px`;
  el.dataset.side = p.side;
}
