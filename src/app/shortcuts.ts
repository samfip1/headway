// Every keyboard shortcut a player can use (INPUT-006). The handlers register through useShortcuts, and the
// shortcut sheet lists the same table, so neither can drift from the other. A feature that adds a key adds it here.
// Development keys (Shift+P, the performance overlay) are not listed.
import { useHotkeys, type HotkeyMap } from './useHotkeys';

export interface Shortcut {
  group:
    'Time' | 'Map' | 'Building on the map' | 'Lines' | 'Weekly upgrade' | 'Replay' | 'Map editor' | 'Menus';
  does: string;
  keys: readonly string[];
  /** Other keys that do the same, not listed. */
  also?: readonly string[];
  /** Listed as "first to last". */
  range?: boolean;
  /** Keeps going while the key is held. Otherwise holding a key counts as one press. */
  repeat?: boolean;
}

export const SHORTCUTS = {
  pause: { group: 'Time', keys: ['Space'], does: 'Pause or resume' },
  slower: { group: 'Time', keys: ['['], does: 'Slow down' },
  faster: { group: 'Time', keys: [']'], does: 'Speed up' },
  pan: {
    group: 'Map',
    keys: ['ArrowLeft', 'ArrowUp', 'ArrowDown', 'ArrowRight'],
    does: 'Move the map',
    repeat: true,
  },
  zoomIn: { group: 'Map', keys: ['+'], also: ['='], does: 'Zoom in', repeat: true }, // = is + without Shift
  zoomOut: { group: 'Map', keys: ['-'], does: 'Zoom out', repeat: true },
  fit: { group: 'Map', keys: ['f'], does: 'Show the whole city' },
  pulse: { group: 'Map', keys: ['p'], does: 'Show or hide Pulse' },
  summary: { group: 'Map', keys: ['n'], does: 'Read the network summary' },
  // Building with the keyboard (A11Y-003): the focused map takes these itself (input/tools/keyboard-route.ts)
  mapKeys: { group: 'Building on the map', keys: ['Enter'], does: 'Start, with the map focused' },
  mapStation: {
    group: 'Building on the map',
    keys: ['Tab', 'shift+Tab'],
    does: 'Next or previous station',
    repeat: true,
  },
  mapAdd: {
    group: 'Building on the map',
    keys: ['Enter'],
    does: 'Add the station to the picked line, or start a line',
  },
  mapRemove: { group: 'Building on the map', keys: ['x'], does: 'Take the station off the picked line' },
  mapTrain: { group: 'Building on the map', keys: ['t'], does: 'Add a train to the picked line' },
  mapCar: { group: 'Building on the map', keys: ['c'], does: 'Add a carriage to the picked line' },
  mapInterchange: { group: 'Building on the map', keys: ['i'], does: 'Make the station an interchange' },
  mapStop: { group: 'Building on the map', keys: ['Escape'], does: 'Stop building on the map' },
  selectLine: {
    group: 'Lines',
    keys: ['1', '2', '3', '4', '5', '6', '7'],
    does: 'Select a line',
    range: true,
  },
  // Backspace is the key a Mac labels Delete
  deleteLine: { group: 'Lines', keys: ['Delete'], also: ['Backspace'], does: 'Delete the selected line' },
  // The draw and edit tools take Esc themselves while a drag is under way
  cancel: { group: 'Lines', keys: ['Escape'], does: 'Cancel a drag or clear the selection' },
  upgrade: { group: 'Weekly upgrade', keys: ['1', '2'], does: 'Take the first or second upgrade' },
  // The replay viewer (REPLAY-004)
  replayPlay: { group: 'Replay', keys: ['Space'], does: 'Play or pause the replay' },
  replayDay: { group: 'Replay', keys: ['ArrowLeft', 'ArrowRight'], does: 'Back or on a day', repeat: true },
  replayWeek: {
    group: 'Replay',
    keys: ['shift+ArrowLeft', 'shift+ArrowRight'],
    does: 'Back or on a week',
    repeat: true,
  },
  replayEnds: { group: 'Replay', keys: ['Home', 'End'], does: 'Go to the start or the end' },
  // The City Creator (CITY-001)
  undo: { group: 'Map editor', keys: ['mod+z'], does: 'Undo' },
  redo: { group: 'Map editor', keys: ['mod+shift+z'], also: ['mod+y'], does: 'Redo' },
  deletePicked: { group: 'Map editor', keys: ['Delete'], also: ['Backspace'], does: 'Delete what is picked' },
  menu: { group: 'Menus', keys: ['Escape'], does: 'Open the pause menu' },
  moveInMenu: { group: 'Menus', keys: ['ArrowUp', 'ArrowDown'], does: 'Move through the menu', repeat: true },
  moveInCards: {
    group: 'Menus',
    keys: ['ArrowLeft', 'ArrowRight'],
    does: 'Move between cities',
    repeat: true,
  },
  help: { group: 'Menus', keys: ['?'], does: 'Show this list' },
} as const satisfies Record<string, Shortcut>;

type ShortcutId = keyof typeof SHORTCUTS;

type Handlers = Partial<Record<ShortcutId, (e: KeyboardEvent) => void>>;

/** The useHotkeys map for shortcuts from the table, on every key each one has. */
export function hotkeys(on: Handlers): HotkeyMap {
  return Object.fromEntries(
    Object.entries(on).flatMap(([id, fn]) => {
      const s: Shortcut = SHORTCUTS[id as ShortcutId];
      const run = s.repeat ? fn : (e: KeyboardEvent) => void (e.repeat || fn(e));
      return [...s.keys, ...(s.also ?? [])].map((k) => [k, run]);
    }),
  );
}

/**
 * Registers shortcuts from the table while the component is mounted (see useHotkeys).
 * @example useShortcuts({ pause: toggle, pan: (e) => move(e.key) });
 */
export const useShortcuts = (on: Handlers): void => useHotkeys(hotkeys(on));
