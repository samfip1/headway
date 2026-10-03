import { describe, expect, test } from 'vitest';
import { CHASE_K, CROWD_PULSE_S } from '@/content/balance';
// oxlint-disable-next-line import/default
import tokens from '@/styles/tokens.css?raw';
import { COLOR_TOKENS, css, LINE_COUNT, mix, parseColor, type Rgba, toMs } from './theme';

describe('parseColor', () => {
  test.each([
    ['#10151F', { r: 16, g: 21, b: 31, a: 1 }],
    ['#fff', { r: 255, g: 255, b: 255, a: 1 }],
    ['#0008', { r: 0, g: 0, b: 0, a: 136 / 255 }],
    ['#ff6a3d80', { r: 255, g: 106, b: 61, a: 128 / 255 }],
    [' rgb(20 26 38 / .82) ', { r: 20, g: 26, b: 38, a: 0.82 }],
    ['rgb(255 255 255/.04)', { r: 255, g: 255, b: 255, a: 0.04 }],
    ['rgba(1, 2, 3, 0.5)', { r: 1, g: 2, b: 3, a: 0.5 }],
    ['rgb(1, 2, 3)', { r: 1, g: 2, b: 3, a: 1 }],
    ['rgb(100% 0% 50% / 25%)', { r: 255, g: 0, b: 127.5, a: 0.25 }],
  ])('%s', (input, want) => expect(parseColor(input)).toEqual(want));

  test.each(['', 'red', '#12', '#12345', 'rgb(1 2)', 'rgb(1 2 x)', 'hsl(1 2% 3%)'])('rejects "%s"', (input) =>
    expect(() => parseColor(input)).toThrow(),
  );

  test('css() round-trips and scales alpha', () => {
    expect(parseColor(css(parseColor('rgb(20 26 38 / .82)'), 0.5))).toEqual({ r: 20, g: 26, b: 38, a: 0.41 });
  });
});

/** The custom properties declared in the first block whose selector contains `head`. */
function block(head: string): Map<string, string> {
  const at = tokens.indexOf(head);
  expect(at, head).toBeGreaterThanOrEqual(0);
  const body = tokens.slice(tokens.indexOf('{', at) + 1, tokens.indexOf('}', at));
  return new Map([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}
const dusk = block("[data-theme='dusk']");
const themes = {
  dusk,
  daylight: new Map([...dusk, ...block("[data-theme='daylight']")]), // Dusk is the base layer
  contrast: new Map([...dusk, ...block("[data-theme='contrast']")]),
};
// The design spec stays out of the repository, so the checks against it run only where docs/ exists
const spec = Object.values(
  import.meta.glob<string>('../../docs/02-design-spec.md', { query: '?raw', import: 'default', eager: true }),
)[0];
const rows = (re: RegExp) => [...spec!.matchAll(re)];
const px = (v: string | undefined) => (v?.endsWith('rem') ? parseFloat(v) * 16 : parseFloat(v ?? 'NaN'));

describe.skipIf(!spec)('tokens.css matches design spec §4–7', () => {
  test('§4.1 theme colours, in all three themes', () => {
    const table = rows(/^\| `--([\w-]+)` \| `([^`]+)` \| `([^`]+)` \| `([^`]+)` \|/gm);
    expect(table.map((m) => m[1])).toEqual([...COLOR_TOKENS]);
    for (const [, name, ...values] of table)
      Object.values(themes).forEach((theme, i) =>
        expect(parseColor(theme.get(name!)!), name).toEqual(parseColor(values[i]!)),
      );
  });

  test('§4.2 line colours; High Contrast uses the Dusk set (D-48)', () => {
    const table = rows(/^\| (\d) \| \w+ \| `(#\w+)` \| `(#\w+)` \|/gm);
    expect(table).toHaveLength(LINE_COUNT);
    for (const [, n, d, l] of table) {
      expect(parseColor(themes.dusk.get(`line-${n}`)!)).toEqual(parseColor(d!));
      expect(parseColor(themes.daylight.get(`line-${n}`)!)).toEqual(parseColor(l!));
      expect(themes.contrast.get(`line-${n}`)).toBe(themes.dusk.get(`line-${n}`));
    }
  });

  test('§5 type scale and radius, §7 durations', () => {
    const scale = block('@theme static');
    const type = rows(/^\| `text-(\w+)` \| (\d+) \/ (\d+) \|/gm);
    expect(type).toHaveLength(9);
    for (const [, name, size, lead] of type) {
      expect(px(scale.get(`text-${name}`)), name).toBe(Number(size));
      expect(px(scale.get(`text-${name}--line-height`)), name).toBe(Number(lead));
    }
    const radius = rows(/^\| `(xs|sm|md|lg|xl|pill)` \| (\d+) \|/gm);
    expect(radius).toHaveLength(6);
    for (const [, name, value] of radius) expect(px(scale.get(`radius-${name}`)), name).toBe(Number(value));
    const motion = block(':root {');
    const durations = rows(/^\| `(\w+)` \| (\d+) ms \|/gm);
    expect(durations).toHaveLength(8);
    for (const [, name, ms] of durations) expect(motion.get(`dur-${name}`)).toBe(`${ms}ms`);
  });

  test('reduced motion zeroes every duration except the fade, which stays ≤ 120 ms', () => {
    for (const head of ["[data-motion='reduce']", 'prefers-reduced-motion']) {
      const reduced = block(head);
      for (const name of block(':root {').keys())
        if (name.startsWith('dur-'))
          expect(parseFloat(reduced.get(name)!), `${head} ${name}`).toBeLessThanOrEqual(
            name === 'dur-fade' ? 120 : 1,
          );
    }
  });
});

describe('Commute Tides tokens (TIDES-003)', () => {
  const lum = (c: { r: number; g: number; b: number }) => {
    const ch = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
  };
  const ratio = (a: Rgba, b: Rgba) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi! + 0.05) / (lo! + 0.05);
  };

  test('every line and the station stroke keep 3:1 on land at full tint, under a glow at its peak', () => {
    for (const [name, theme] of Object.entries(themes)) {
      const get = (k: string) => parseColor(theme.get(k)!);
      const ink = [get('text-1'), ...Array.from({ length: LINE_COUNT }, (_, i) => get(`line-${i + 1}`))];
      for (const look of ['dawn', 'rush', 'night']) {
        const tinted = mix(get('land'), get(`tide-${look}`), 1); // a token's alpha is how far it blends in
        for (const land of [tinted, mix(tinted, get('tide-glow'), 1)])
          for (const c of ink) expect(ratio(c, land), `${name} ${look}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  test('blend at most 35 %, and not at all in High Contrast', () => {
    for (const [name, theme] of Object.entries(themes))
      for (const look of ['dawn', 'rush', 'night']) {
        const a = parseColor(theme.get(`tide-${look}`)!).a;
        expect(a, `${name} ${look}`).toBeLessThanOrEqual(0.35);
        if (name === 'contrast') expect(a).toBe(0);
      }
    expect(parseColor(themes.contrast.get('tide-glow')!).a).toBe(0);
  });
});

describe('High Contrast map (A11Y-002)', () => {
  test('no glow, patterns always on, lines 8 and station outlines 4; the other themes 7 and 3', () => {
    const map = (name: keyof typeof themes) =>
      ['line-glow', 'line-patterns', 'line-width', 'station-stroke'].map((k) =>
        parseFloat(themes[name].get(k)!),
      );
    expect(map('contrast')).toEqual([0, 1, 8, 4]);
    expect(map('dusk')).toEqual([0.14, 0, 7, 3]);
    expect(map('daylight')).toEqual(map('dusk'));
  });
});

test('toMs reads a CSS time in either unit, as the minifier may write it (UI-022)', () => {
  expect([toMs('220ms'), toMs('.22s'), toMs(' 3s '), toMs('2.5s'), toMs('1ms')]).toEqual([
    220, 220, 3000, 2500, 1,
  ]);
});

describe('motion timings live only in tokens.css and balance.ts (UI-022)', () => {
  const files = Object.entries(
    import.meta.glob<string>(['/src/**/*.{ts,tsx,css}', '!/src/**/*.{test,bench}.ts'], {
      query: '?raw',
      import: 'default',
      eager: true,
    }),
  ).filter(([path]) => !/\/(tokens\.css|balance\.ts)$/.test(path));
  /** The source without its comments, which may quote any value they like. */
  const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const hits = (re: RegExp, only = /./) =>
    files.flatMap(([path, text]) =>
      only.test(path) ? [...code(text).matchAll(re)].map((m) => `${path}: ${m[1] ?? m[0]}`) : [],
    );

  test('no CSS time and no easing curve is written anywhere else', () => {
    expect(files.length).toBeGreaterThan(100); // the glob found the source
    // `_` may stand before a time: it is a space inside a Tailwind arbitrary value
    expect([...hits(/(?<![A-Za-z0-9$#.-])\d*\.?\d+m?s(?![\w-])/g), ...hits(/cubic-bezier\(/g)]).toEqual([]);
  });

  test('no animation timing is a constant in the UI or the renderer', () => {
    // Rates and pacing, not how long anything moves or shows (D-141): the screen-reader queue's gap, the network
    // summary's refresh, the Pulse list's refresh, the timeline's seek throttle, the replay's follow, a day in ms,
    // how often the map editor keeps a scratch copy (CITY-006), and Auto quality's frame budgets and windows (PERF-005).
    const pacing = new Set([
      'GAP_MS',
      'SUMMARY_MS',
      'LIST_MS',
      'THROTTLE_MS',
      'TICK_MS',
      'DAY_MS',
      'SCRATCH_MS',
      'WINDOW_MS',
      'SLOW_MS',
      'FAST_MS',
      'UP_AFTER_MS',
    ]);
    const found = hits(
      /\bconst\s+([A-Z][A-Z0-9_]*_(?:MS|S|K))\s*=\s*[\d.]/g,
      /^\/src\/(ui|screens|render|app)\//,
    );
    expect(found.filter((h) => !pacing.has(h.split(': ')[1]!))).toEqual([]);
  });

  test.skipIf(!spec)('§7 canvas table matches balance.ts', () => {
    const k = new Map(rows(/^\| ([^|`]+?) \| (\d+) \| /gm).map((m) => [m[1]!, Number(m[2])]));
    expect(k.get('Arriving or leaving')).toBe(CHASE_K.enter);
    expect(k.get('Emphasis')).toBe(CHASE_K.emphasis);
    expect(k.get('Train headlight')).toBe(CHASE_K.light);
    expect(k.get('Camera ease')).toBe(CHASE_K.camera);
    const [, calm, danger] = /Period ([\d.]+) s → ([\d.]+) s/.exec(spec!)!;
    expect([Number(calm), Number(danger)]).toEqual([CROWD_PULSE_S.calm, CROWD_PULSE_S.danger]);
    const [, tick] = /Counts up over (\d+) ms/.exec(spec!)!;
    expect(block(':root {').get('dur-count')).toBe(`${tick}ms`);
  });
});
