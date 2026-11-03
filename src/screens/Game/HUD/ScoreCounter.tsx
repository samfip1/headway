// The score (UI-010, design spec §7 "Score tick" and §9 B): counts up over 400 ms, eased out, and never backward.
// It reads the HUD store through its own subscription and writes textContent through a ref, so neither a score
// change nor the count-up causes a React commit. In Endless a second line counts those who gave up, and the share
// delivered (MODE-003).
import { useEffect, useRef } from 'react';
import { useGame } from '@/app/GameContext';
import { reducedMotion } from '@/app/nav';
import { efficiency } from '@/sim/stats';
import { cssMs } from '@/ui/cx';
import { Island } from './Islands';

const fmt = (n: number) => `${n.toLocaleString()} delivered`;
/** Whole percent, rounded down: 100 % only while nobody has given up. */
export const percent = (x: number) => `${Math.floor(x * 100)}\u00a0%`;

export function ScoreCounter({ lost = false }: { lost?: boolean }) {
  const { hud } = useGame();
  const el = useRef<HTMLSpanElement>(null);
  const gone = useRef<HTMLSpanElement>(null);
  const share = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let shown = hud.getSnapshot().score;
    let from = shown;
    let to = shown;
    let start = 0;
    let count = 0;
    let raf = 0;
    const paint = () => void (el.current && (el.current.textContent = fmt(shown)));
    const frame = (now: number) => {
      const t = Math.min(1, (now - start) / count);
      shown = Math.max(shown, Math.round(from + (to - from) * (1 - (1 - t) ** 3)));
      paint();
      raf = t < 1 ? requestAnimationFrame(frame) : 0;
    };
    let was: object | null = null;
    const paintLost = () => {
      const s = hud.getSnapshot();
      if (!gone.current || !share.current || s === was) return;
      was = s;
      gone.current.textContent = `${s.lost.toLocaleString()} lost`;
      share.current.textContent = percent(efficiency({ delivered: s.score, lost: s.lost }));
    };
    paint();
    paintLost();
    const unsubscribe = hud.subscribe(() => {
      paintLost();
      const score = hud.getSnapshot().score;
      if (score <= to) return; // a lower score (a new game) is never animated backward
      from = shown;
      to = score;
      if (reducedMotion()) {
        shown = to;
        paint();
        return;
      }
      start = performance.now();
      count = cssMs('--dur-count');
      raf ||= requestAnimationFrame(frame);
    });
    return () => {
      unsubscribe();
      cancelAnimationFrame(raf);
    };
  }, [hud]);
  return (
    <Island className="flex min-h-10 flex-col justify-center text-sm whitespace-nowrap tabular-nums pointer-coarse:min-h-11">
      <span ref={el} />
      {lost && (
        <span className="flex gap-2 text-xs text-text-2">
          <span ref={gone} />
          <span title="Of the passengers whose trip is over, the share delivered">
            <span ref={share} />
            <span className="sr-only"> delivered</span>
          </span>
        </span>
      )}
    </Island>
  );
}
