// Pulse heat (PULSE-002, product spec F1, design spec §4.3): where passengers appear, as a soft field under the
// lines. Once per Pulse sample at most, the sampler's spawn grid is softened by a small blur, scaled so its busiest
// cell is 1, coloured through a 256-entry ramp and written into a canvas one pixel per cell. Every frame that canvas
// is stretched over the city with smoothing. It fades in and out over --dur-fade, and High Contrast keeps it off
// until the player turns it on (theme.heat.shown).
import { PULSE_GRID } from '@/content/balance';
import type { LayerFactory } from '../renderer';
import type { CanvasTheme, Rgba } from '../theme';

const { w: GW, h: GH } = PULSE_GRID;
/** Binomial weights over 7 cells, close to a Gaussian of σ 1.2 cells; run across, then down. */
const KERNEL = [1, 6, 15, 20, 15, 6, 1].map((k) => k / 64);
const R = 3;

/**
 * 256 RGBA entries for heat 0–1: transparent → --info at `heat.low` → --warning → --danger at `heat.high`, the
 * alpha cap. Read it as a Uint32Array to copy a pixel at a time.
 */
export function heatRamp(theme: CanvasTheme): Uint8ClampedArray {
  const { low, high } = theme.heat;
  const stops: [Rgba, number][] = [
    [theme.info, 0],
    [theme.info, low],
    [theme.warning, (low + high) / 2],
    [theme.danger, high],
  ];
  const out = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const t = (i / 255) * (stops.length - 1);
    const k = Math.min(stops.length - 2, Math.floor(t));
    const f = t - k;
    const [a, aa] = stops[k]!;
    const [b, ba] = stops[k + 1]!;
    out[i * 4] = a.r + (b.r - a.r) * f;
    out[i * 4 + 1] = a.g + (b.g - a.g) * f;
    out[i * 4 + 2] = a.b + (b.b - a.b) * f;
    out[i * 4 + 3] = (aa + (ba - aa) * f) * 255;
  }
  return out;
}

function blur(src: Float32Array, dst: Float32Array, across: boolean): void {
  for (let y = 0; y < GH; y++)
    for (let x = 0; x < GW; x++) {
      let sum = 0;
      for (let k = -R; k <= R; k++) {
        const xx = across ? x + k : x;
        const yy = across ? y : y + k;
        if (xx >= 0 && xx < GW && yy >= 0 && yy < GH) sum += src[yy * GW + xx]! * KERNEL[k + R]!;
      }
      dst[y * GW + x] = sum;
    }
}

/** Writes the heat of `grid` (PULSE_GRID cells) into `out`, one pixel per cell; `a` and `b` are grid-sized scratch. */
export function heatPixels(
  grid: Float32Array,
  ramp: Uint32Array,
  out: Uint32Array,
  a: Float32Array,
  b: Float32Array,
): void {
  blur(grid, a, true);
  blur(a, b, false);
  let max = 0;
  for (const v of b) if (v > max) max = v;
  const scale = max > 0 ? 255 / max : 0;
  for (let i = 0; i < b.length; i++) out[i] = ramp[Math.round(b[i]! * scale)]!;
}

export const pulseHeat: LayerFactory = () => {
  let canvas: HTMLCanvasElement | null = null;
  let img: ImageData | null = null;
  let pixels: Uint32Array = new Uint32Array(0);
  let ramp: Uint32Array = new Uint32Array(0);
  let forTheme: CanvasTheme | null = null;
  let drawn = -1; // sampler.samples when the canvas was last written
  let shown = 0; // opacity, 0–1
  const a = new Float32Array(GW * GH);
  const b = new Float32Array(GW * GH);

  return (ctx, world, { pulse, dt }, theme) => {
    const on = pulse.on && !pulse.heatOff && (pulse.heat ?? theme.heat.shown);
    const step = theme.fade > 0 ? dt / theme.fade : 1;
    shown = Math.min(1, Math.max(0, shown + (on ? step : -step)));
    if (shown === 0) return;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.width = GW;
      canvas.height = GH;
      img = canvas.getContext('2d')!.createImageData(GW, GH);
      pixels = new Uint32Array(img.data.buffer);
    }
    if (theme !== forTheme) {
      ramp = new Uint32Array(heatRamp(theme).buffer);
      forTheme = theme;
      drawn = -1;
    }
    if (pulse.sampler.samples !== drawn) {
      heatPixels(pulse.sampler.grid, ramp, pixels, a, b);
      canvas.getContext('2d')!.putImageData(img!, 0, 0);
      drawn = pulse.sampler.samples;
    }
    ctx.globalAlpha = shown;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, 0, 0, world.city.bounds.w, world.city.bounds.h);
  };
};
