// Game-object glyphs, defined once as SVG path data (DESIGN-006, design spec §6 Icons and §8). The canvas draws
// them through Path2D and React through <path d>, so the map and the UI can never drift apart.
// Box: 24×24 units centred on (12,12). Shapes are centred on their area centroid, not their bounding box.
import type { Symbol } from '@/sim/types';

export const BOX = 24;

/** District symbols. Optical sizes: circle Ø20, triangle circumradius 11.5, square 17 with radius 2. */
export const SYMBOL_PATHS: Record<Symbol, string> = {
  res: 'M2 12A10 10 0 1 1 22 12A10 10 0 1 1 2 12Z',
  off: 'M12 0.5L21.96 17.75H2.04Z',
  ret: 'M5.5 3.5H18.5A2 2 0 0 1 20.5 5.5V18.5A2 2 0 0 1 18.5 20.5H5.5A2 2 0 0 1 3.5 18.5V5.5A2 2 0 0 1 5.5 3.5Z',
  hos: 'M9.5 2H14.5A1.5 1.5 0 0 1 16 3.5V8H20.5A1.5 1.5 0 0 1 22 9.5V14.5A1.5 1.5 0 0 1 20.5 16H16V20.5A1.5 1.5 0 0 1 14.5 22H9.5A1.5 1.5 0 0 1 8 20.5V16H3.5A1.5 1.5 0 0 1 2 14.5V9.5A1.5 1.5 0 0 1 3.5 8H8V3.5A1.5 1.5 0 0 1 9.5 2Z',
  uni: 'M12 1L21.53 6.5V17.5L12 23L2.47 17.5V6.5Z',
  sta: 'M7 6H17A6 6 0 0 1 17 18H7A6 6 0 0 1 7 6Z',
  air: 'M4 3L23 12L4 21L9 12Z',
  // Outline of three r=6 circles 5 from the centre, so a stroke shows no inner arcs.
  prk: 'M6.24 8.67A6 6 0 1 1 17.76 8.67A6 6 0 1 1 12 18.65A6 6 0 1 1 6.24 8.67Z',
  hbr: 'M1 16.67A11 11 0 0 1 23 16.67Z',
};

export type Resource = 'loco' | 'car' | 'bridge' | 'tunnel' | 'interchange';

/** Resource icons (HUD inventory, upgrade cards). Holes use the even-odd rule. */
export const RESOURCE_PATHS: Record<Resource, string> = {
  loco: 'M4 5H17A5 5 0 0 1 17 15H4A2 2 0 0 1 2 13V7A2 2 0 0 1 4 5ZM13 7.5V10.5H17.5V7.5ZM5.5 17.5A1.5 1.5 0 1 0 8.5 17.5A1.5 1.5 0 1 0 5.5 17.5ZM14.5 17.5A1.5 1.5 0 1 0 17.5 17.5A1.5 1.5 0 1 0 14.5 17.5Z',
  car: 'M4 5H20A2 2 0 0 1 22 7V13A2 2 0 0 1 20 15H4A2 2 0 0 1 2 13V7A2 2 0 0 1 4 5ZM5 7.5V10.5H10.5V7.5ZM13.5 7.5V10.5H19V7.5ZM4.5 17.5A1.5 1.5 0 1 0 7.5 17.5A1.5 1.5 0 1 0 4.5 17.5ZM16.5 17.5A1.5 1.5 0 1 0 19.5 17.5A1.5 1.5 0 1 0 16.5 17.5Z',
  bridge: 'M1 6.5H23V9.5H21V17.5H18V14.5A6 6 0 0 0 6 14.5V17.5H3V9.5H1Z',
  tunnel: 'M2 21.5V12.5A10 10 0 0 1 22 12.5V21.5H17V14.5A5 5 0 0 0 7 14.5V21.5Z',
  interchange:
    'M2 12A10 10 0 1 1 22 12A10 10 0 1 1 2 12ZM4.5 12A7.5 7.5 0 1 0 19.5 12A7.5 7.5 0 1 0 4.5 12ZM7 12A5 5 0 1 1 17 12A5 5 0 1 1 7 12Z',
};

/** UI glyphs (design spec §6 Icons): filled and square-ended, in the same box. */
export const UI_PATHS = { pause: 'M6 4H10V20H6ZM14 4H18V20H14Z' };

export type Glyph = Symbol | Resource | keyof typeof UI_PATHS;
export const GLYPH_PATHS: Record<Glyph, string> = { ...SYMBOL_PATHS, ...RESOURCE_PATHS, ...UI_PATHS };

/** Pointer hit radius of a glyph drawn at `size`: the half-box, which every shape fits inside. */
export const symbolHitRadius = (size: number): number => size / 2;

const cache = new Map<Glyph, Path2D>();

/** The glyph's Path2D in box units, built on first use (Path2D needs a DOM, so never at import). */
export function glyphPath(kind: Glyph): Path2D {
  let p = cache.get(kind);
  if (!p) cache.set(kind, (p = new Path2D(GLYPH_PATHS[kind])));
  return p;
}

/**
 * Draws a glyph centred on (x, y), `size` units across, with the context's current fillStyle, and with its
 * strokeStyle at the current lineWidth (unscaled by `size`) unless `stroke` is false.
 */
export function drawSymbol(
  ctx: CanvasRenderingContext2D,
  kind: Glyph,
  x: number,
  y: number,
  size: number,
  stroke = true,
): void {
  const k = size / BOX;
  const lineWidth = ctx.lineWidth;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  ctx.translate(-BOX / 2, -BOX / 2);
  ctx.lineWidth = lineWidth / k;
  const p = glyphPath(kind);
  ctx.fill(p, 'evenodd');
  if (stroke) ctx.stroke(p);
  ctx.restore();
}

/** The part of a transform fillGlyph needs: the context's base transform, read once a frame with getTransform(). */
export type Base = Pick<DOMMatrix, 'a' | 'b' | 'c' | 'd' | 'e' | 'f'>;

/**
 * Fills a glyph centred on (x, y), `size` units across, upright, through the base transform `m`: one setTransform and
 * one fill, no save/restore, for drawing many. Leaves the transform set; the caller puts `m` back afterwards.
 */
export function fillGlyph(
  ctx: CanvasRenderingContext2D,
  m: Base,
  kind: Glyph,
  x: number,
  y: number,
  size: number,
): void {
  const k = size / BOX;
  const X = x - size / 2;
  const Y = y - size / 2;
  ctx.setTransform(m.a * k, m.b * k, m.c * k, m.d * k, m.a * X + m.c * Y + m.e, m.b * X + m.d * Y + m.f);
  ctx.fill(glyphPath(kind), 'evenodd');
}
