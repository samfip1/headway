// Global keyboard shortcuts (UI-005): one window listener for the whole app. Each useHotkeys call registers a
// map; the most recently mounted map that has the key wins, so a screen's keys shadow the shell's.
import { useLayoutEffect, useRef } from 'react';

export type HotkeyMap = Record<string, (e: KeyboardEvent) => void>;
type Keys = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>;

const MODS = ['ctrl', 'alt', 'shift', 'meta'] as const;
export const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * The canonical name of a key press: modifiers in a fixed order, then the key. "Space" for the space bar,
 * letters in lower case. Shift is dropped for symbols it produces, so `?` matches whatever layout typed it.
 * @example comboOf({ key: 'Z', ctrlKey: true, shiftKey: true, … }) === 'ctrl+shift+z'
 */
export function comboOf(e: Keys): string {
  const key = e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const shiftIsTheSymbol = e.key.length === 1 && e.key.toLowerCase() === e.key.toUpperCase() && e.key !== ' ';
  const held = { ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey && !shiftIsTheSymbol, meta: e.metaKey };
  return [...MODS.filter((m) => held[m]), key].join('+');
}

/** A map key ('mod+z', 'Shift+A', '?') in comboOf's form. `mod` is ⌘ on Apple devices and Ctrl elsewhere. */
export function normalizeCombo(combo: string, mac = IS_MAC): string {
  const parts = combo.split(/\+(?!$)/); // the last + is the key itself: '+', 'ctrl++'
  const key = parts.pop()!;
  const mods = new Set(
    parts.map((p) => (p.toLowerCase() === 'mod' ? (mac ? 'meta' : 'ctrl') : p.toLowerCase())),
  );
  return comboOf({
    key: key === 'Space' ? ' ' : key,
    ctrlKey: mods.has('ctrl'),
    altKey: mods.has('alt'),
    shiftKey: mods.has('shift'),
    metaKey: mods.has('meta'),
  });
}

const stack: { current: Record<string, (e: KeyboardEvent) => void> }[] = [];

// Whether the pointer was used since the last Tab. Not :focus-visible, which Chromium also sets on a radio whose
// label was clicked.
let pointed = false;
const onPointerDown = () => void (pointed = true);

function onKeyDown(e: KeyboardEvent): void {
  if (e.key === 'Tab') pointed = false;
  if (e.defaultPrevented || e.isComposing) return;
  const t = e.target;
  // Typing goes to the field. A radio reached with Tab keeps only its arrow keys; one just clicked, such as a
  // speed, keeps none, so Space still pauses and the arrows still pan.
  // A switch keeps only Space, which flips it, so P still closes Pulse after a click on one of its switches.
  const radio = t instanceof HTMLInputElement && t.type === 'radio';
  const checkbox = t instanceof HTMLInputElement && t.type === 'checkbox';
  if (
    radio
      ? e.key.startsWith('Arrow') && !pointed
      : checkbox
        ? e.key === ' '
        : t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
  )
    return;
  // A modal owns the keyboard, even when a click on its background has left focus on the body. So does the open
  // popover the key was pressed in. Cancelling their Esc would also stop the browser closing them. Esc closes an
  // open auto popover wherever focus is (the train popover's last carriage going leaves it on the body), so then it
  // does nothing else.
  if (
    document.querySelector('dialog[open]') ||
    (t instanceof Element && t.closest(':popover-open')) ||
    (e.key === 'Escape' && document.querySelector('[popover=auto]:popover-open'))
  )
    return;
  const combo = comboOf(e);
  for (let i = stack.length - 1; i >= 0; i--) {
    const fn = stack[i]!.current[combo];
    if (fn) {
      e.preventDefault();
      fn(e);
      return;
    }
  }
}

/**
 * Registers shortcuts while the component is mounted. The map is refreshed after every render, so no dependency
 * list is needed. Both happen in layout effects, before the browser paints: a key pressed at what is on screen
 * always reaches that render's handlers (a passive effect can run frames later on a busy page).
 * @example useHotkeys({ Space: togglePause, 'mod+z': undo, '?': showHelp });
 */
export function useHotkeys(map: HotkeyMap): void {
  const entry = useRef<Record<string, (e: KeyboardEvent) => void>>({});
  useLayoutEffect(() => {
    entry.current = Object.fromEntries(Object.entries(map).map(([k, fn]) => [normalizeCombo(k), fn]));
  });
  useLayoutEffect(() => {
    if (!stack.length) {
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('pointerdown', onPointerDown, true);
    }
    stack.push(entry);
    return () => {
      stack.splice(stack.indexOf(entry), 1);
      if (!stack.length) {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('pointerdown', onPointerDown, true);
      }
    };
  }, []);
}
