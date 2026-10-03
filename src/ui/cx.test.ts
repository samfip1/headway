import { expect, test } from 'vitest';
import { cx } from './cx';

test('cx joins truthy class names with single spaces', () => {
  expect(cx('a', false, 'b', null, undefined, '', 'c')).toBe('a b c');
  expect(cx()).toBe('');
  expect(cx(false)).toBe('');
});
