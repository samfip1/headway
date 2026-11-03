import { expect, test } from 'vitest';
import { MODES, rulesErrors, rulesFor } from './modes';

test('classic matches tech spec §13', () => {
  expect(rulesFor('classic')).toEqual({
    gameOver: true,
    unlimited: false,
    upgrades: 'weekly',
    overflow: 'timer',
    tides: true,
    editableMap: false,
    demandScale: 1,
  });
});

test('overrides merge over the preset, and the result is a copy', () => {
  const r = rulesFor('classic', { lineCap: 3, demandScale: 1.5, tides: false });
  expect(r).toMatchObject({ lineCap: 3, demandScale: 1.5, tides: false, gameOver: true });
  r.demandScale = 9;
  expect(MODES.classic.demandScale).toBe(1);
});

test('keys that are not rules are ignored, including __proto__ from JSON', () => {
  const hostile = JSON.parse('{ "speed": 4, "__proto__": { "gameOver": false }, "lineCap": 2 }');
  const r = rulesFor('classic', hostile);
  expect(r).not.toHaveProperty('speed');
  expect(r.gameOver).toBe(true);
  expect(r.lineCap).toBe(2);
  expect(Object.getPrototypeOf(r)).toBe(Object.prototype);
});

test('every preset is a sensible rule set', () => {
  for (const rules of Object.values(MODES)) {
    expect(rules.demandScale).toBeGreaterThan(0);
    expect(['weekly', 'ridership', 'none']).toContain(rules.upgrades);
    expect(['timer', 'giveUp', 'ignore']).toContain(rules.overflow);
    expect(JSON.parse(JSON.stringify(rules))).toEqual(rules);
  }
});

test('rulesErrors passes every preset and checks challenge rules', () => {
  for (const id of Object.keys(MODES) as (keyof typeof MODES)[])
    expect(rulesErrors(rulesFor(id))).toEqual([]);
  const ok = (o: unknown) => rulesErrors({ ...rulesFor('classic'), lineCap: 3, objective: o });
  expect(ok({ kind: 'deliver', n: 500, withinWeeks: 6 })).toEqual([]);
  expect(ok({ kind: 'survive', weeks: 8 })).toEqual([]);
  expect(ok({ kind: 'calmInterchanges', minutes: 5 })).toEqual([]);
  expect(ok({ kind: 'deliver', n: 0 })).toEqual(['rules.objective: invalid value']);
  expect(ok({ kind: 'fly' })).toEqual(['rules.objective: invalid value']);
  expect(rulesErrors({ ...rulesFor('classic'), lineCap: 0, demandScale: NaN })).toEqual([
    'rules.demandScale: invalid value',
    'rules.lineCap: invalid value',
  ]);
});
