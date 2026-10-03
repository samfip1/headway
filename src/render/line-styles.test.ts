import { expect, test } from 'vitest';
import { LINE_PATTERNS } from './line-styles';
import { LINE_COUNT } from './theme';

test('every line has its own pattern (DESIGN-005)', () => {
  expect(LINE_PATTERNS).toHaveLength(LINE_COUNT);
  const keys = LINE_PATTERNS.map((p) => JSON.stringify(p));
  expect(new Set(keys).size).toBe(LINE_COUNT);
});

test('dashed gaps stay visible under the 7 px round caps', () => {
  for (const { dash } of LINE_PATTERNS) {
    expect(dash.length % 2).toBe(0);
    dash.forEach((len, i) => {
      expect(len).toBeGreaterThanOrEqual(0);
      if (i % 2 === 1) expect(len).toBeGreaterThan(7);
    });
  }
});
