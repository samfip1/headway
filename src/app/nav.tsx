// Screen navigation (UI-005). No router: the current screen is App state, mirrored into browser history so the
// back button works. Screen changes cross-fade through the View Transitions API, or a CSS fade without it.
import { createContext, use } from 'react';
import { flushSync } from 'react-dom';

export const SCREENS = [
  'menu',
  'citySelect',
  'game',
  'stats',
  'achievements',
  'replay',
  'daily',
  'editor',
  'devGallery',
] as const;
export type Screen = (typeof SCREENS)[number];
export type Params = Record<string, string | number>;
export interface Route {
  screen: Screen;
  params?: Params;
}

export interface Nav {
  route: Route;
  /** Show a screen and add it to the browser history. */
  navigate: (screen: Screen, params?: Params) => void;
  /** The browser's back. */
  back: () => void;
}

export const NavContext = createContext<Nav | null>(null);

/** A screen with unsaved work sets `ask` while it has some (CITY-001). Then the browser's back, and a Back button
 *  (the same thing), stays on the screen and calls it instead: the screen asks the player, clears `ask` and goes
 *  back again to leave. */
export const leaving: { ask: (() => void) | null } = { ask: null };

export function useNav(): Nav {
  const nav = use(NavContext);
  if (!nav) throw new Error('useNav() needs <App> above it');
  return nav;
}

/** A route read back from `history.state`, which may be anything (another build, another page): null if invalid. */
export function routeFrom(state: unknown): Route | null {
  if (typeof state !== 'object' || state === null) return null;
  const { screen, params } = state as { screen?: unknown; params?: unknown };
  if (!SCREENS.includes(screen as Screen)) return null;
  if (params === undefined) return { screen: screen as Screen };
  if (typeof params !== 'object' || params === null) return null;
  const ok = Object.values(params).every((v) => typeof v === 'string' || typeof v === 'number');
  return ok ? { screen: screen as Screen, params: params as Params } : null;
}

export const NO_VIEW_TRANSITIONS = typeof document !== 'undefined' && !('startViewTransition' in document);

/** Reduced motion is on, from the OS setting or the in-game one (design spec §7). */
export const reducedMotion = (): boolean => {
  const m = document.documentElement.dataset.motion; // 'full' is the in-game "off", which beats the OS
  return m === 'reduce' || (m !== 'full' && matchMedia('(prefers-reduced-motion: reduce)').matches);
};

/** Applies a screen change with a cross-fade, or at once under reduced motion. */
export function transition(update: () => void): void {
  if (NO_VIEW_TRANSITIONS || reducedMotion()) update();
  else document.startViewTransition(() => flushSync(update));
}
