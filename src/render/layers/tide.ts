// Commute Tides on the map (TIDES-003, design spec §8). The land takes the part of the day's tint (dawn, a rush,
// night; none at midday or in a weekend's daytime), and the stations of any district sending more passengers than
// usual glow. With motion one look crossfades into the next over BLEND ticks either side of a turn; under reduced
// motion it steps at the turn. High Contrast's tints and glow are transparent, so nothing is drawn there.
import { tideFactor, tideRow, tideSpan } from '@/sim/tides';
import type { TideRow } from '@/sim/types';
import type { LayerFactory, Motion } from '../renderer';
import { type CanvasTheme, css, type Rgba, type TideLook } from '../theme';

const LOOK: Record<TideRow, TideLook | null> = {
  dawn: 'dawn',
  am: 'rush',
  mid: null,
  pm: 'rush',
  night: 'night',
  weekend: null,
};
/** Ticks either side of a turn over which one look gives way to the next: a second at 1×. */
export const BLEND = 30;
/** World units from a station's centre to where its glow has faded out (design spec §8). */
const GLOW_R = 60;
/** The glow sprite's size in px: drawn scaled, so it only needs to be smooth. */
const SPRITE = 128;
const NONE: Rgba = { r: 0, g: 0, b: 0, a: 0 };

export interface Blend {
  a: number;
  b: number;
  /** How much of tick `a`'s look: 1 away from a turn, ½ on it. */
  k: number;
}

/** The two ticks whose looks make up the moment `x` (a tick and a fraction). */
export function blendAt(x: number, motion: Motion): Blend {
  const tick = Math.floor(x);
  if (motion === 'reduced') return { a: tick, b: tick, k: 1 };
  const { from, to } = tideSpan(tick);
  if (to - x < BLEND) return { a: tick, b: to, k: 0.5 + (to - x) / (2 * BLEND) };
  if (from > 0 && x - from < BLEND) return { a: tick, b: from - 1, k: 0.5 + (x - from) / (2 * BLEND) };
  return { a: tick, b: tick, k: 1 };
}

const tintOf = (theme: CanvasTheme, tick: number): Rgba => {
  const look = LOOK[tideRow(tick)];
  return look ? theme.tide[look] : NONE;
};

/** The land's tint for a blend: each look weighted by its own alpha, so one with no tint fades the other out. */
export function tintAt(theme: CanvasTheme, { a, b, k }: Blend): Rgba {
  const ca = tintOf(theme, a);
  const cb = tintOf(theme, b);
  const wa = ca.a * k;
  const wb = cb.a * (1 - k);
  const alpha = wa + wb;
  if (!(alpha > 0)) return NONE;
  return {
    r: (ca.r * wa + cb.r * wb) / alpha,
    g: (ca.g * wa + cb.g * wb) / alpha,
    b: (ca.b * wa + cb.b * wb) / alpha,
    a: alpha,
  };
}

/** A radial gradient from the glow colour at its alpha to nothing, drawn once per theme. */
function glowSprite(c: Rgba): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = SPRITE;
  const ctx = sprite.getContext('2d')!;
  const g = ctx.createRadialGradient(SPRITE / 2, SPRITE / 2, 0, SPRITE / 2, SPRITE / 2, SPRITE / 2);
  g.addColorStop(0, css(c));
  g.addColorStop(1, css(c, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SPRITE, SPRITE);
  return sprite;
}

export const tide: LayerFactory = () => {
  let forTheme: CanvasTheme | null = null;
  let sprite: HTMLCanvasElement | null = null;

  return (ctx, world, view, theme) => {
    if (!world.rules.tides) return;
    const mix = blendAt(world.tick + view.alpha, view.motion);
    const tint = tintAt(theme, mix);
    if (tint.a > 0) {
      ctx.fillStyle = css(tint);
      ctx.fillRect(0, 0, world.city.bounds.w, world.city.bounds.h);
    }
    if (theme !== forTheme) {
      sprite = theme.tide.glow.a > 0 ? glowSprite(theme.tide.glow) : null;
      forTheme = theme;
    }
    if (!sprite) return;
    for (const s of world.stations) {
      const busy = (tick: number) => (tideFactor(world, 'spawn', s.symbol, tick) > 1 ? 1 : 0);
      const glow = mix.k * busy(mix.a) + (1 - mix.k) * busy(mix.b);
      if (glow <= 0) continue;
      ctx.globalAlpha = glow;
      ctx.drawImage(sprite, s.pos.x - GLOW_R, s.pos.y - GLOW_R, 2 * GLOW_R, 2 * GLOW_R);
    }
  };
};
