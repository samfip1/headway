// React's way into the running game (CORE-006, tech spec §10): one context holding the `Game`, and `useHud` for
// the snapshot the HUD shows. Nothing else in React touches the engine.
import { createContext, useContext, useSyncExternalStore } from 'react';
import type { Game } from '@/engine/game';
import type { HudSnapshot } from '@/engine/hud-store';

export const GameContext = createContext<Game | null>(null);

export function useGame(): Game {
  const game = useContext(GameContext);
  if (!game) throw new Error('useGame() needs a <GameContext> with the running game above it');
  return game;
}

/**
 * One slice of the HUD snapshot. The component re-renders only when that slice changes, so select a field or
 * compute a primitive: a new object or array built inside the selector never compares equal.
 * @example
 * const score = useHud((s) => s.score);
 */
export function useHud<T>(select: (s: HudSnapshot) => T): T {
  const { hud } = useGame();
  return useSyncExternalStore(hud.subscribe, () => select(hud.getSnapshot()));
}
