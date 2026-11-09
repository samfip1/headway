import { expect, test, vi } from 'vitest';
import { hotkeys } from './shortcuts';

const press = (key: string, repeat = false) => ({ key, repeat }) as KeyboardEvent;

test('a shortcut answers on every key it has, listed or not', () => {
  const zoomIn = vi.fn();
  const deleteLine = vi.fn();
  const map = hotkeys({ zoomIn, deleteLine });
  expect(Object.keys(map)).toEqual(['+', '=', 'Delete', 'Backspace']);
  for (const [key, fn] of Object.entries(map)) fn(press(key));
  expect(zoomIn).toHaveBeenCalledTimes(2);
  expect(deleteLine).toHaveBeenCalledTimes(2);
});

test('a held key counts once, except for the map and menu keys', () => {
  const pause = vi.fn();
  const pan = vi.fn();
  const map = hotkeys({ pause, pan });
  for (const repeat of [false, true, true]) {
    map.Space!(press(' ', repeat));
    map.ArrowLeft!(press('ArrowLeft', repeat));
  }
  expect(pause).toHaveBeenCalledTimes(1);
  expect(pan).toHaveBeenCalledTimes(3);
});
