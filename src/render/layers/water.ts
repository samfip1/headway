// Water (CANVAS-004): the city's water polygons as one Path2D, built once per city and filled even-odd (so the
// islands inside Port Calla's bay are land), with a --shore edge 2 screen px wide at every zoom. The city's
// accent (--city-<accent>, D-50) tints both; High Contrast sets it transparent, which leaves them untouched.
//
// Water is clipped to the city: a river or the sea stops square at the edge of the sheet, where the land layer's
// --offmap begins. Polygon vertices on the city edge are pushed outward first, so the edges that close a polygon
// along the border lie outside the clip and get no shore line.
import type { CityConfig, Vec } from '@/sim/types';
import type { LayerFactory } from '../renderer';
import { type CanvasTheme, css, mix } from '../theme';

/** Far enough out that the shore stroke along a closing edge (2 px at zoom 0.35 is about 6 units) is clipped. */
const BEYOND = 100;
const SHORE_PX = 2;
/** How far the city accent pulls the water and the shore towards it. */
const TINT_WATER = 0.14;
const TINT_SHORE = 0.45;

function waterPath({ water, bounds }: CityConfig): Path2D {
  const out = (v: number, max: number) => (v <= 0 ? -BEYOND : v >= max ? max + BEYOND : v);
  const path = new Path2D();
  for (const poly of water) {
    poly.forEach((p: Vec, i) => {
      const x = out(p.x, bounds.w);
      const y = out(p.y, bounds.h);
      if (i === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    });
    path.closePath();
  }
  return path;
}

export const water: LayerFactory = () => {
  let city: CityConfig | null = null;
  let path = new Path2D();
  let forTheme: CanvasTheme | null = null;
  let fill = '';
  let shore = '';

  return (ctx, world, { camera }, theme) => {
    if (world.city !== city) {
      city = world.city;
      path = waterPath(city);
      forTheme = null;
    }
    if (theme !== forTheme) {
      const accent = city.accent ? theme.cities[city.accent] : undefined;
      fill = css(accent ? mix(theme.water, accent, TINT_WATER) : theme.water);
      shore = css(accent ? mix(theme.shore, accent, TINT_SHORE) : theme.shore);
      forTheme = theme;
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, city.bounds.w, city.bounds.h);
    ctx.clip();
    ctx.fillStyle = fill;
    ctx.fill(path, 'evenodd');
    ctx.strokeStyle = shore;
    ctx.lineWidth = SHORE_PX / camera.zoom;
    ctx.lineJoin = 'round';
    ctx.stroke(path);
    ctx.restore();
  };
};
