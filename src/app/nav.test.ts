import { expect, test } from 'vitest';
import { routeFrom } from './nav';

test('routeFrom accepts only well-formed routes from history.state', () => {
  expect(routeFrom({ screen: 'game', params: { city: 'verrow', seed: 7 } })).toEqual({
    screen: 'game',
    params: { city: 'verrow', seed: 7 },
  });
  expect(routeFrom({ screen: 'menu' })).toEqual({ screen: 'menu' });
  for (const bad of [null, 'menu', 42, {}, { screen: 'admin' }, { screen: 'game', params: { x: {} } }])
    expect(routeFrom(bad)).toBeNull();
});
