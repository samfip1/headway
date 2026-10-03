import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkTheme, contrast, deltaE2000, hexToRgb, readThemes } from './check-palette.ts';

describe('deltaE2000', () => {
  // Sharma, Wu & Dalal (2005), supplementary test data, pairs 1, 7, 17 and 25.
  it.each([
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
  ] as const)('%j vs %j = %d', (a, b, want) => {
    expect(deltaE2000([...a], [...b])).toBeCloseTo(want, 4);
    expect(deltaE2000([...b], [...a])).toBeCloseTo(want, 4);
  });
});

describe('contrast', () => {
  it('matches WCAG reference values', () => {
    expect(contrast(hexToRgb('#ffffff'), hexToRgb('#000000'))).toBeCloseTo(21, 5);
    expect(contrast(hexToRgb('#767676'), hexToRgb('#ffffff'))).toBeCloseTo(4.54, 2);
    expect(contrast(hexToRgb('#959595'), hexToRgb('#ffffff'))).toBeCloseTo(3.0, 1);
  });
});

describe('palette', () => {
  const themes = readThemes(readFileSync('src/styles/tokens.css', 'utf8'));

  it('reads all three themes with 7 lines each', () => {
    expect(Object.keys(themes)).toEqual(['dusk', 'daylight', 'contrast']);
    for (const t of Object.values(themes)) expect(t.lines).toHaveLength(7);
    expect(themes.contrast!.lines).toEqual(themes.dusk!.lines);
  });

  it.each(['dusk', 'daylight', 'contrast'])('%s passes the colour-vision check', (name) => {
    expect(checkTheme(name, themes[name]!).failures).toEqual([]);
  });

  it('flags a pair that collapses under deuteranopia', () => {
    const t = { ...themes.dusk!, lines: [...themes.dusk!.lines] };
    t.lines[5] = '#ff6a3d'.replace('6a', '70'); // nearly line 1
    t.lines[0] = '#ff6a3d';
    expect(checkTheme('dusk', t).failures.some((f) => f.includes('lines 1–6'))).toBe(true);
  });
});
