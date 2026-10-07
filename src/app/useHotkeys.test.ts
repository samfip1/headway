import { expect, test } from 'vitest';
import { comboOf, normalizeCombo } from './useHotkeys';

const press = (key: string, mods: Partial<Record<'ctrl' | 'alt' | 'shift' | 'meta', boolean>> = {}) =>
  comboOf({ key, ctrlKey: !!mods.ctrl, altKey: !!mods.alt, shiftKey: !!mods.shift, metaKey: !!mods.meta });

test('comboOf names key presses canonically', () => {
  expect(press(' ')).toBe('Space');
  expect(press('p')).toBe('p');
  expect(press('P', { shift: true })).toBe('shift+p'); // a capital is still the letter, plus shift
  expect(press('Z', { ctrl: true, shift: true })).toBe('ctrl+shift+z');
  expect(press('?', { shift: true })).toBe('?'); // shift is how ? is typed, not part of the shortcut
  expect(press('1', { alt: true })).toBe('alt+1');
  expect(press('Escape')).toBe('Escape');
  expect(press('ArrowLeft', { shift: true })).toBe('shift+ArrowLeft');
  expect(press('z', { meta: true, ctrl: true, alt: true, shift: true })).toBe('ctrl+alt+shift+meta+z');
});

test('normalizeCombo maps how shortcuts are written to what comboOf produces', () => {
  expect(normalizeCombo('Space')).toBe('Space');
  expect(normalizeCombo('Shift+A')).toBe('shift+a');
  expect(normalizeCombo('meta+ctrl+Z')).toBe('ctrl+meta+z'); // order doesn't matter
  expect(normalizeCombo('mod+z', true)).toBe('meta+z');
  expect(normalizeCombo('mod+z', false)).toBe('ctrl+z');
  expect(normalizeCombo('shift+?')).toBe('?');
  expect(normalizeCombo('Escape')).toBe('Escape');
  expect(normalizeCombo('+')).toBe('+'); // + is a key as well as the separator
  expect(normalizeCombo('ctrl++')).toBe('ctrl++');
});
