import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { Button, IconButton, type ButtonProps } from './Button';

const html = (props: ButtonProps, label = 'Go') => renderToStaticMarkup(h(Button, props, label));

test('a plain button: type="button", hover and press styles, no busy flag', () => {
  const out = html({ variant: 'primary' });
  expect(out).toMatch(/^<button type="button"/);
  expect(out).toContain('hover:brightness-106');
  expect(out).not.toMatch(/glow|translate/); // no lift or glow on hover (D-53)
  expect(out).toContain('active:scale-97');
  expect(out).not.toContain('aria-busy');
});

test.each<[string, ButtonProps]>([
  ['disabled', { disabled: true }],
  ['aria-disabled', { 'aria-disabled': true }],
  ['loading', { loading: true }],
])('%s: no hover or press styles', (_, props) => {
  const out = html({ variant: 'primary', ...props });
  expect(out).not.toContain('hover:');
  expect(out).not.toContain('active:scale');
});

test('disabled leaves the tab order; aria-disabled stays focusable and says why it looks off', () => {
  expect(html({ disabled: true })).toMatch(/ disabled=""/);
  const locked = html({ 'aria-disabled': true });
  expect(locked).not.toMatch(/ disabled=""/);
  expect(locked).toContain('aria-disabled="true"');
  expect(locked).toContain('opacity-40');
});

test('loading: aria-busy; the spinner swaps the icon, or covers hidden content to lock the width', () => {
  const withIcon = html({ loading: true, icon: h('svg', { id: 'icon' }) });
  expect(withIcon).toContain('aria-busy="true"');
  expect(withIcon).not.toContain('id="icon"');
  expect(withIcon).not.toContain('invisible');
  const bare = html({ loading: true });
  expect(bare).toContain('invisible');
  expect(bare.match(/animate-spin/g)).toHaveLength(1); // the overlay spinner
  expect(bare).toContain('Go'); // still there, holding the width
});

test('the button sets no position of its own, so callers can place it', () => {
  expect(html({ loading: true })).not.toMatch(/\b(relative|absolute)\b/);
});

test('IconButton is square and named by its label', () => {
  const out = renderToStaticMarkup(h(IconButton, { label: 'Pause' }, h('svg')));
  expect(out).toContain('aria-label="Pause"');
  expect(out).toContain('size-10');
});
