// DESIGN-005: proves the 7 line colours stay apart under colour-vision deficiency. For each theme it simulates
// protanopia, deuteranopia and tritanopia (Machado et al. 2009, severity 1), then checks ΔE2000 ≥ 12 between
// every pair of lines and WCAG contrast ≥ 3:1 for every line against --land. Colours are read from
// src/styles/tokens.css, the one source of truth. Usage: `node scripts/check-palette.ts` (exits 1 on failure).
import { readFileSync } from 'node:fs';

export const MIN_DELTA_E = 12;
export const MIN_CONTRAST = 3;

type Rgb = [number, number, number];
type Mat = [Rgb, Rgb, Rgb];

/** Machado, Oliveira & Fernandes 2009, severity 1.0, applied to linear RGB. */
export const SIMULATIONS: Record<string, Mat | null> = {
  normal: null,
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};

export const hexToRgb = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const toLinear = (c: number) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** The colour as seen with the given deficiency, in linear RGB (clamped to the sRGB gamut). */
export const simulate = (rgb: Rgb, m: Mat | null): Rgb => {
  const l = rgb.map(toLinear) as Rgb;
  if (!m) return l;
  return m.map((row) => clamp01(row[0] * l[0] + row[1] * l[1] + row[2] * l[2])) as Rgb;
};

/** WCAG 2 relative luminance of a linear RGB colour. */
export const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(simulate(a, null)), luminance(simulate(b, null))].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (hi + 0.05) / (lo + 0.05);
};

/** Linear RGB → CIE Lab (D65). */
export const linearToLab = ([r, g, b]: Rgb): Rgb => {
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 / 116) * t + 16 / 116);
  const [fx, fy, fz] = [f(x), f(y), f(z)];
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
};

/** CIEDE2000 (Sharma, Wu & Dalal 2005), kL = kC = kH = 1. */
export const deltaE2000 = ([L1, a1, b1]: Rgb, [L2, a2, b2]: Rgb) => {
  const rad = Math.PI / 180;
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cm7 = ((C1 + C2) / 2) ** 7;
  const G = 0.5 * (1 - Math.sqrt(Cm7 / (Cm7 + 25 ** 7)));
  const ap1 = (1 + G) * a1;
  const ap2 = (1 + G) * a2;
  const Cp1 = Math.hypot(ap1, b1);
  const Cp2 = Math.hypot(ap2, b2);
  const hue = (b: number, a: number) => (b === 0 && a === 0 ? 0 : (Math.atan2(b, a) / rad + 360) % 360);
  const hp1 = hue(b1, ap1);
  const hp2 = hue(b2, ap2);

  const dL = L2 - L1;
  const dC = Cp2 - Cp1;
  let dh = 0;
  if (Cp1 * Cp2 !== 0) {
    dh = hp2 - hp1;
    if (dh > 180) dh -= 360;
    else if (dh < -180) dh += 360;
  }
  const dH = 2 * Math.sqrt(Cp1 * Cp2) * Math.sin((dh / 2) * rad);

  const Lm = (L1 + L2) / 2;
  const Cm = (Cp1 + Cp2) / 2;
  let hm = hp1 + hp2;
  if (Cp1 * Cp2 !== 0) {
    if (Math.abs(hp1 - hp2) <= 180) hm /= 2;
    else hm = hm < 360 ? (hm + 360) / 2 : (hm - 360) / 2;
  }
  const T =
    1 -
    0.17 * Math.cos((hm - 30) * rad) +
    0.24 * Math.cos(2 * hm * rad) +
    0.32 * Math.cos((3 * hm + 6) * rad) -
    0.2 * Math.cos((4 * hm - 63) * rad);
  const dTheta = 30 * Math.exp(-(((hm - 275) / 25) ** 2));
  const Cm7p = Cm ** 7;
  const RC = 2 * Math.sqrt(Cm7p / (Cm7p + 25 ** 7));
  const SL = 1 + (0.015 * (Lm - 50) ** 2) / Math.sqrt(20 + (Lm - 50) ** 2);
  const SC = 1 + 0.045 * Cm;
  const SH = 1 + 0.015 * Cm * T;
  const RT = -Math.sin(2 * dTheta * rad) * RC;
  return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH));
};

export type ThemeColours = { land: string; lines: string[] };

/** Reads --land and --line-1..7 for each theme block of tokens.css. High Contrast inherits Dusk's lines (D-48). */
export const readThemes = (css: string): Record<string, ThemeColours> => {
  const block = (sel: RegExp) => {
    const m = css.match(sel);
    if (!m) throw new Error(`theme block ${sel} not found in tokens.css`);
    const body = css.slice(m.index! + m[0].length, css.indexOf('\n}', m.index));
    const get = (name: string) => body.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})\\b`, 'i'))?.[1];
    return { land: get('land'), lines: Array.from({ length: 7 }, (_, i) => get(`line-${i + 1}`)) };
  };
  const dusk = block(/\[data-theme='dusk'\]\s*\{/);
  const day = block(/\[data-theme='daylight'\]\s*\{/);
  const hc = block(/\[data-theme='contrast'\]\s*\{/);
  const full = (
    t: { land?: string | undefined; lines: (string | undefined)[] },
    name: string,
  ): ThemeColours => {
    if (!t.land || t.lines.some((l) => !l)) throw new Error(`${name}: missing --land or --line-N hex values`);
    return { land: t.land, lines: t.lines as string[] };
  };
  return {
    dusk: full(dusk, 'dusk'),
    daylight: full(day, 'daylight'),
    contrast: full({ land: hc.land, lines: dusk.lines }, 'contrast'),
  };
};

export type Failure = string;

/** Checks one theme; returns the report lines and any failures. */
export const checkTheme = (name: string, t: ThemeColours): { report: string[]; failures: Failure[] } => {
  const report: string[] = [];
  const failures: Failure[] = [];
  const land = hexToRgb(t.land);
  const lines = t.lines.map(hexToRgb);

  report.push(`\n${name.toUpperCase()}  land ${t.land}`);
  report.push(
    `  contrast vs land: ${lines.map((l, i) => `L${i + 1} ${contrast(l, land).toFixed(2)}`).join('  ')}`,
  );
  lines.forEach((l, i) => {
    const c = contrast(l, land);
    if (c < MIN_CONTRAST) failures.push(`${name}: line ${i + 1} contrast ${c.toFixed(2)} < ${MIN_CONTRAST}`);
  });

  for (const [sim, m] of Object.entries(SIMULATIONS)) {
    const lab = lines.map((l) => linearToLab(simulate(l, m)));
    report.push(`  ${sim} ΔE2000:`);
    report.push(`        ${lab.map((_, j) => `L${j + 1}`.padStart(6)).join('')}`);
    lab.forEach((a, i) => {
      const row = lab.map((b, j) => (j <= i ? '     ·' : deltaE2000(a, b).toFixed(1).padStart(6)));
      report.push(`    L${i + 1}  ${row.join('')}`);
      for (let j = i + 1; j < lab.length; j++) {
        const d = deltaE2000(a, lab[j]!);
        if (d < MIN_DELTA_E)
          failures.push(`${name}/${sim}: lines ${i + 1}–${j + 1} ΔE ${d.toFixed(1)} < ${MIN_DELTA_E}`);
      }
    });
  }
  return { report, failures };
};

if (import.meta.main) {
  const themes = readThemes(readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8'));
  const failures: Failure[] = [];
  for (const [name, t] of Object.entries(themes)) {
    const r = checkTheme(name, t);
    console.log(r.report.join('\n'));
    failures.push(...r.failures);
  }
  if (failures.length) {
    console.error(`\nPalette check failed:\n  ${failures.join('\n  ')}`);
    process.exit(1);
  }
  console.log('\nPalette check passed.');
}
