// The canvas side of the design tokens (DESIGN-004, tech spec §8): tokens.css is read once through
// getComputedStyle and parsed, so the renderer can mix alphas and blend colours without hard-coding any.
import { CITIES } from '@/content/cities';

/** A colour with 0–255 channels and 0–1 alpha. */
export type Rgba = { r: number; g: number; b: number; a: number };

/** The §4.1 theme colours, named exactly as their tokens. */
export const COLOR_TOKENS = [
  'land',
  'land-grain',
  'offmap',
  'water',
  'shore',
  'surface-1',
  'surface-2',
  'surface-3',
  'hairline',
  'text-1',
  'text-2',
  'text-3',
  'accent',
  'accent-ink',
  'danger',
  'warning',
  'success',
  'info',
] as const;
export const LINE_COUNT = 7;

/** City map tints (MAP-003, D-50): a city's `accent` names `--city-<accent>`. */
export const CITY_ACCENTS = [
  ...new Set(Object.values(CITIES).flatMap((c) => (c.accent ? [c.accent] : []))),
] as const;

export type CanvasTheme = Record<(typeof COLOR_TOKENS)[number], Rgba> & {
  /** `--line-1..7`, index 0 is line 1. */
  lines: Rgba[];
  /** `--city-<accent>` by accent name. A transparent one means "no tint in this theme". */
  cities: Record<string, Rgba>;
  /** `--line-glow`: the lines' glow alpha; 0 turns off every glow on the map (High Contrast). */
  lineGlow: number;
  /** `--line-patterns`: every line shows its pattern, whatever the setting (High Contrast). */
  linePatterns: boolean;
  /** `--line-width`, `--station-stroke`: world units at zoom 1 (A11Y-002: heavier in High Contrast). */
  lineWidth: number;
  stationStroke: number;
  /** `--heat-low`, `--heat-high`: Pulse heat alpha at the --info stop and at its cap. `--heat-shown`: the heat shows
   * until the player says otherwise (not in High Contrast). */
  heat: { low: number; high: number; shown: boolean };
  /** `--dur-fade` in seconds: opacity fades, shortened under reduced motion. */
  fade: number;
  /** `--tide-*` (TIDES-003): the land's tint for each look, and the busy districts' glow; each alpha is its peak. */
  tide: Record<TideLook | 'glow', Rgba>;
};
export type TideLook = 'dawn' | 'rush' | 'night';

const channel = (s: string, max: number) => {
  const v = s.endsWith('%') ? (parseFloat(s) / 100) * max : parseFloat(s);
  if (!Number.isFinite(v)) throw new Error(`bad colour channel "${s}"`);
  return Math.min(max, Math.max(0, v));
};

/** Parses the colour forms tokens.css uses: #rgb, #rgba, #rrggbb, #rrggbbaa, and rgb()/rgba() in either syntax. */
export function parseColor(input: string): Rgba {
  const s = input.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s)?.[1];
  if (hex) {
    const full = hex.length <= 4 ? [...hex].map((c) => c + c).join('') : hex;
    const n = (i: number) => parseInt(full.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: full.length === 8 ? n(6) / 255 : 1 };
  }
  const fn = /^rgba?\((.*)\)$/.exec(s)?.[1];
  const parts = fn?.split(/[\s,/]+/).filter(Boolean);
  if (!parts || (parts.length !== 3 && parts.length !== 4)) throw new Error(`unsupported colour "${input}"`);
  const [r, g, b, a = '1'] = parts as [string, string, string, string?];
  return { r: channel(r, 255), g: channel(g, 255), b: channel(b, 255), a: channel(a, 1) };
}

/** `a` moved `t` (0–1) of the way to `b`, scaled by b's alpha: a transparent `b` leaves `a` as it is. */
export function mix(a: Rgba, b: Rgba, t: number): Rgba {
  const k = t * b.a;
  return { r: a.r + (b.r - a.r) * k, g: a.g + (b.g - a.g) * k, b: a.b + (b.b - a.b) * k, a: a.a };
}

/** A CSS time in ms. The build's minifier writes a token's `220ms` as `.22s`, so both units turn up (UI-022). */
export function toMs(time: string): number {
  const t = time.trim();
  return parseFloat(t) * (t.endsWith('ms') ? 1 : t.endsWith('s') ? 1000 : 1);
}

/** A colour as a canvas style string, with its alpha scaled by `alpha`. */
export const css = (c: Rgba, alpha = 1): string => `rgb(${c.r} ${c.g} ${c.b} / ${c.a * alpha})`;

let cache = new WeakMap<Element, CanvasTheme>();

/** The active theme's colours, read from `el`'s computed style. Cached until `refreshTokens()`. */
export function readTokens(el: Element = document.documentElement): CanvasTheme {
  let theme = cache.get(el);
  if (!theme) {
    const style = getComputedStyle(el);
    const read = (name: string) => parseColor(style.getPropertyValue(`--${name}`));
    theme = {
      ...(Object.fromEntries(COLOR_TOKENS.map((k) => [k, read(k)])) as Record<
        (typeof COLOR_TOKENS)[number],
        Rgba
      >),
      lines: Array.from({ length: LINE_COUNT }, (_, i) => read(`line-${i + 1}`)),
      cities: Object.fromEntries(CITY_ACCENTS.map((a) => [a, read(`city-${a}`)])),
      lineGlow: parseFloat(style.getPropertyValue('--line-glow')) || 0,
      linePatterns: parseFloat(style.getPropertyValue('--line-patterns')) > 0,
      lineWidth: parseFloat(style.getPropertyValue('--line-width')),
      stationStroke: parseFloat(style.getPropertyValue('--station-stroke')),
      heat: {
        low: parseFloat(style.getPropertyValue('--heat-low')) || 0,
        high: parseFloat(style.getPropertyValue('--heat-high')) || 0,
        shown: parseFloat(style.getPropertyValue('--heat-shown')) > 0,
      },
      fade: (toMs(style.getPropertyValue('--dur-fade')) || 0) / 1000,
      tide: {
        dawn: read('tide-dawn'),
        rush: read('tide-rush'),
        night: read('tide-night'),
        glow: read('tide-glow'),
      },
    };
    cache.set(el, theme);
  }
  return theme;
}

/** Forget the cached colours: call after changing `data-theme` (or a city accent), before the next frame. */
export function refreshTokens(): void {
  cache = new WeakMap();
}
