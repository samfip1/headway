// The Breakdown chapter's panel (REPLAY-005, product spec F2): which station couldn't cope, when it began to
// overcrowd, and its queue over the last 2 minutes against what it holds, with the playhead on it.
import { useId } from 'react';
import { TICK_HZ } from '@/content/balance';
import type { Marker, MarkerLog } from '@/features/replay/markers';
import { Button } from '@/ui/Button';
import { Island } from '../Game/HUD/Islands';
import { shortTime } from './Timeline';

const before = (ticks: number) => {
  const s = Math.round(ticks / TICK_HZ);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
};

interface Props {
  markers: readonly Marker[];
  queue: MarkerLog['queue'];
  tick: number;
  onClose: () => void;
}

export function BreakdownPanel({ markers, queue, tick, onClose }: Props) {
  const id = useId();
  const over = markers.findLast((m) => m.kind === 'over');
  const began =
    over?.station === undefined
      ? undefined
      : markers.findLast((m) => m.kind === 'crowd' && m.station === over.station);
  const x0 = queue[0]?.tick ?? 0;
  const x1 = queue.at(-1)?.tick ?? 1;
  const top = Math.max(1, ...queue.map((q) => Math.max(q.waiting, q.capacity))) * 1.15;
  const line = (y: (q: MarkerLog['queue'][number]) => number) =>
    queue.map((q) => `${q.tick},${top - y(q)}`).join(' ');
  const peak = Math.max(0, ...queue.map((q) => q.waiting));
  const room = queue.at(-1)?.capacity;

  return (
    <Island className="grid w-full max-w-sm gap-2 md:py-3">
      <section aria-labelledby={id} className="grid gap-2">
        <div className="flex items-center justify-between gap-2">
          <h2 id={id} className="font-display text-base font-bold">
            Breakdown
          </h2>
          <Button size="sm" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
        {over && (
          <p className="text-sm">
            {over.text}.
            {began && (
              <span className="text-text-2">
                {' '}
                It began to overcrowd on {shortTime(began.tick)}, {before(over.tick - began.tick)} before the
                end.
              </span>
            )}
          </p>
        )}
        {queue.length > 1 && (
          <>
            <svg
              aria-hidden
              viewBox={`${x0} 0 ${x1 - x0} ${top}`}
              preserveAspectRatio="none"
              className="h-8 w-full rounded-sm bg-surface-2 md:h-12"
            >
              <polyline
                points={line((q) => q.capacity)}
                fill="none"
                stroke="currentColor"
                strokeDasharray="4 3"
                vectorEffect="non-scaling-stroke"
                className="text-text-3"
              />
              <polyline
                points={line((q) => q.waiting)}
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                className="text-danger"
              />
              {tick >= x0 && tick <= x1 && (
                <line
                  x1={tick}
                  x2={tick}
                  y1={0}
                  y2={top}
                  stroke="currentColor"
                  vectorEffect="non-scaling-stroke"
                  className="text-text-1"
                />
              )}
            </svg>
            <p className="text-xs text-text-2">
              Waiting there over the last 2 minutes: up to {peak}, with room for {room}.
            </p>
          </>
        )}
      </section>
    </Island>
  );
}
