import { expect, test } from 'vitest';
import { SYMBOLS } from '@/sim/city';
import { BOX, GLYPH_PATHS, RESOURCE_PATHS, SYMBOL_PATHS, symbolHitRadius } from './symbols';

const ARGS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, A: 7, C: 6, S: 4, Q: 4, T: 2, Z: 0 };

/** Walks an SVG path the way a renderer would; throws on bad grammar. Returns every endpoint it visits. */
function endpoints(d: string): [number, number][] {
  const tokens: string[] = d.match(/[a-z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/gi) ?? [];
  expect(d.replace(/[\s,]/g, '')).toBe(tokens.join('')); // nothing outside the grammar
  const pts: [number, number][] = [];
  let x = 0;
  let y = 0;
  let start: [number, number] = [0, 0];
  let i = 0;
  expect(tokens[0]).toMatch(/^[Mm]$/);
  while (i < tokens.length) {
    const cmd = tokens[i++]!;
    const n = ARGS[cmd.toUpperCase()];
    if (n === undefined) throw new Error(`unknown command ${cmd} in ${d}`);
    const rel = cmd !== cmd.toUpperCase();
    do {
      const a: number[] = tokens.slice(i, i + n).map(Number);
      if (a.length !== n || a.some((v) => !Number.isFinite(v)))
        throw new Error(`bad args for ${cmd} in ${d}`);
      i += n;
      const C = cmd.toUpperCase();
      if (C === 'Z') [x, y] = start;
      else if (C === 'H') x = (rel ? x : 0) + a[0]!;
      else if (C === 'V') y = (rel ? y : 0) + a[0]!;
      else {
        if (C === 'A')
          expect(a[0]! > 0 && a[1]! > 0 && [0, 1].includes(a[3]!) && [0, 1].includes(a[4]!)).toBe(true);
        x = (rel ? x : 0) + a[n - 2]!;
        y = (rel ? y : 0) + a[n - 1]!;
        if (C === 'M') start = [x, y];
      }
      pts.push([x, y]);
    } while (n > 0 && i < tokens.length && !/[a-z]/i.test(tokens[i]!));
  }
  expect(tokens.at(-1)).toMatch(/^[Zz]$/); // every glyph is a closed shape
  return pts;
}

test('every district symbol has a path, and there are 5 resource icons', () => {
  expect(Object.keys(SYMBOL_PATHS).sort()).toEqual([...SYMBOLS].sort());
  expect(Object.keys(RESOURCE_PATHS)).toHaveLength(5);
});

test.each(Object.entries(GLYPH_PATHS))('%s parses and stays inside the box', (_, d) => {
  const pts = endpoints(d);
  expect(pts.length).toBeGreaterThan(2);
  for (const [x, y] of pts) {
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThanOrEqual(BOX);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y).toBeLessThanOrEqual(BOX);
  }
});

test('the walker rejects bad paths', () => {
  for (const d of ['L1 1Z', 'M1 1 L2Z', 'M1 1 X2 2Z', 'M1 1 L2 2', 'M1 1A0 2 0 0 1 3 3Z', 'M1 1 L2 2 #Z'])
    expect(() => endpoints(d), d).toThrow();
});

test('the hit radius covers the whole box', () => expect(symbolHitRadius(18)).toBe(9));
