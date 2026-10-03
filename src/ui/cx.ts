import { toMs } from '@/render/theme';

/** Joins class names, skipping falsy ones: `cx('a', on && 'b')`. */
export const cx = (...names: (string | false | null | undefined)[]): string =>
  names.filter(Boolean).join(' ');

/** A token from tokens.css as the page has it now, e.g. `cssVar('--ease-enter')`. */
export const cssVar = (name: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** A duration token in ms, e.g. `cssMs('--dur-base')`; reduced motion is already applied. */
export const cssMs = (name: string): number => toMs(cssVar(name));
