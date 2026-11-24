// Screen-reader announcements (A11Y-004). `announce(text, rank)` can come from anywhere; <Announcer /> reads them
// out through two visually hidden live regions. At most one every 2 s: one that comes sooner waits, and of those
// waiting the most important is said (the newest, among equals). Rank 2, game over, is said at once and
// assertively. The Accessibility switch turns them all off.
// `echo(text)` is different: the answer to a key the player just pressed on the map (A11Y-003), said at once in a
// region of its own, outside the pacing and whatever the switch says.
import { useEffect, useRef } from 'react';
import { useSettings } from '@/persist/settings';

/** 0: news, 1: needs the player soon (80 % crowding, a refusal), 2: game over. */
export type Rank = 0 | 1 | 2;

const GAP_MS = 2000;

export const announce = (text: string, rank: Rank = 0) =>
  dispatchEvent(new CustomEvent('hw:announce', { detail: { text, rank } }));

export const echo = (text: string) => dispatchEvent(new CustomEvent('hw:echo', { detail: text }));

/** A new node each time, so the same words twice are read twice. */
const write = (el: HTMLElement | null, text: string) => {
  const said = document.createElement('span');
  said.textContent = text;
  el?.replaceChildren(said);
};

/** Passes what it's given to `say`, no more than once every `gap` ms by `now`, as above. */
export function pacer(say: (text: string, rank: Rank) => void, now: () => number, gap = GAP_MS) {
  let last = -Infinity;
  let held: { text: string; rank: Rank } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    timer = undefined;
    if (!held) return;
    say(held.text, held.rank);
    held = null;
    last = now();
  };
  return {
    add(text: string, rank: Rank) {
      if (!held || rank >= held.rank) held = { text, rank };
      const wait = held.rank === 2 ? 0 : last + gap - now();
      if (wait > 0) timer ??= setTimeout(flush, wait);
      else {
        clearTimeout(timer);
        flush();
      }
    },
    stop: () => clearTimeout(timer),
  };
}

export function Announcer() {
  const polite = useRef<HTMLDivElement>(null);
  const loud = useRef<HTMLDivElement>(null);
  const echoed = useRef<HTMLDivElement>(null);
  const on = useSettings((s) => s.announce);
  useEffect(() => {
    const hear = (e: Event) => write(echoed.current, (e as CustomEvent<string>).detail);
    addEventListener('hw:echo', hear);
    return () => removeEventListener('hw:echo', hear);
  }, []);
  useEffect(() => {
    if (!on) return;
    const paced = pacer(
      (text, rank) => write((rank === 2 ? loud : polite).current, text),
      () => performance.now(),
    );
    const hear = (e: Event) => {
      const { text, rank } = (e as CustomEvent<{ text: string; rank: Rank }>).detail;
      paced.add(text, rank);
    };
    addEventListener('hw:announce', hear);
    return () => {
      removeEventListener('hw:announce', hear);
      paced.stop();
    };
  }, [on]);
  return (
    <>
      <div ref={polite} role="status" className="sr-only" />
      <div ref={loud} aria-live="assertive" className="sr-only" />
      <div ref={echoed} role="status" className="sr-only" />
    </>
  );
}
