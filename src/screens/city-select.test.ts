import { expect, test } from 'vitest';
import { CITIES } from '@/content/cities';
import type { CityConfig } from '@/sim/types';
import { levelOf, lockedBecause } from './CitySelect';

const city = (over: Partial<CityConfig>): CityConfig => ({ ...CITIES.verrow!, id: 'x', ...over });

test('a city with an unlock rule is locked until the records list it, with the rule in words', () => {
  const fords = city({ unlock: { kind: 'deliver', n: 500 } });
  const mere = city({ unlock: { kind: 'survive', weeks: 10 } });
  expect(lockedBecause(fords, [])).toBe('Deliver 500 in one game');
  expect(lockedBecause(mere, [])).toBe('Last 10 weeks in one game');
  expect(lockedBecause(fords, ['x'])).toBeNull();
  expect(lockedBecause(city({}), [])).toBeNull(); // no rule: open from the start
});

test('difficulty 1 is level 1, 1.1 is 2, and 1.2 and up are 3', () => {
  expect([0.8, 1, 1.1, 1.2, 2].map((difficulty) => levelOf(city({ difficulty })))).toEqual([1, 1, 2, 3, 3]);
  const { difficulty: _, ...plain } = CITIES.verrow!;
  expect(levelOf(plain)).toBe(1); // none given: 1
  expect(levelOf(CITIES.verrow!)).toBe(1);
  expect(levelOf(CITIES['port-calla']!)).toBe(2);
});
