// Land (CANVAS-004): the renderer has already cleared to --land. Past the city's edge this paints --offmap, so the
// city reads as a sheet with an end (stations only ever appear on it); on the city it adds a faint grain in
// --land-grain. The grain is a 128×128 noise tile from a seeded generator (stable screenshots), anchored to the map
// so it moves with it, but one tile pixel per CSS pixel at every zoom so it never turns blocky. High Contrast has
// --land-grain equal to --land, so there is no grain there.
import { float, seedStreams } from '@/sim/rng';
import type { LayerFactory } from '../renderer';
import { type CanvasTheme, css } from '../theme';

const TILE = 128;
const GRAIN_SEED = 0x6a7e;

function grainTile(theme: CanvasTheme): HTMLCanvasElement {
  const tile = document.createElement('canvas');
  tile.width = tile.height = TILE;
  const ctx = tile.getContext('2d')!;
  const img = ctx.createImageData(TILE, TILE);
  const { r, g, b } = theme['land-grain'];
  const rng = seedStreams(GRAIN_SEED).map;
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = r;
    img.data[i + 1] = g;
    img.data[i + 2] = b;
    img.data[i + 3] = float(rng) * 255;
  }
  ctx.putImageData(img, 0, 0);
  return tile;
}

const same = (a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }) =>
  a.r === b.r && a.g === b.g && a.b === b.b;

export const land: LayerFactory = () => {
  let forTheme: CanvasTheme | null = null;
  let pattern: CanvasPattern | null = null;
  let offmap = '';
  const unit = new DOMMatrix();

  return (ctx, world, { camera: c }, theme) => {
    if (theme !== forTheme) {
      pattern = same(theme['land-grain'], theme.land) ? null : ctx.createPattern(grainTile(theme), 'repeat');
      offmap = css(theme.offmap);
      forTheme = theme;
    }
    const { w, h } = world.city.bounds;
    const x0 = c.x - c.w / (2 * c.zoom);
    const y0 = c.y - c.h / (2 * c.zoom);
    const x1 = c.x + c.w / (2 * c.zoom);
    const y1 = c.y + c.h / (2 * c.zoom);
    if (x0 < 0 || y0 < 0 || x1 > w || y1 > h) {
      ctx.fillStyle = offmap;
      ctx.beginPath();
      ctx.rect(x0, y0, x1 - x0, y1 - y0);
      ctx.rect(0, 0, w, h);
      ctx.fill('evenodd');
    }
    if (!pattern) return;
    unit.a = unit.d = 1 / c.zoom; // one tile pixel per CSS pixel
    pattern.setTransform(unit);
    ctx.fillStyle = pattern;
    const gx = Math.max(0, x0);
    const gy = Math.max(0, y0);
    ctx.fillRect(gx, gy, Math.min(w, x1) - gx, Math.min(h, y1) - gy);
  };
};
