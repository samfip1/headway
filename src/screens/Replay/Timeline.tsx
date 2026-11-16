// The replay timeline (REPLAY-004, design spec §9): back to the start, play or pause, the speed, a scrubber over a
// week ruler, and the time it shows. Dragging seeks at most every 100 ms and once more where it's let go, so the map
// follows the thumb. Above the track, a marker for each thing that happened (REPLAY-005): one Tab stop, the arrows
// move between them, and a click or Enter goes there.
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import type { Speed } from '@/engine/game';
import type { Marker, MarkerKind } from '@/features/replay/markers';
import { clockOf, TICKS_PER_DAY, TICKS_PER_WEEK } from '@/sim/clock';
import { IconButton } from '@/ui/Button';
import { cx } from '@/ui/cx';
import { DAYS } from '../Game/HUD/TopBar';

export const SPEEDS = [0.5, 1, 2, 4, 8, 16] as const satisfies readonly Speed[];
const THROTTLE_MS = 100;
/** Week labels on the ruler, at most. */
const LABELS = 10;

export const timeOf = (tick: number) => {
  const { week, day } = clockOf(tick);
  return `${DAYS[day]}, Week ${week}`;
};
/** "W4 Tue", for the marker tooltips. */
export const shortTime = (tick: number) => {
  const { week, day } = clockOf(tick);
  return `W${week} ${DAYS[day]}`;
};

/** Each kind's shape, in the 12-unit box, and colour; the legend shows the same. */
export const MARKS: Record<MarkerKind, { name: string; d: string; className: string }> = {
  station: {
    name: 'New station',
    d: 'M6 2.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z',
    className: 'text-text-2',
  },
  edit: { name: 'Line edit', d: 'M4.5 1.5h3v9h-3z', className: 'text-info' },
  upgrade: { name: 'Weekly pick', d: 'M6 1 11 6 6 11 1 6z', className: 'text-accent' },
  crowd: { name: 'Overcrowding', d: 'M6 1.5 11 10.5H1z', className: 'text-warning' },
  over: {
    name: 'Game over',
    d: 'M2 3.5 3.5 2 6 4.5 8.5 2 10 3.5 7.5 6 10 8.5 8.5 10 6 7.5 3.5 10 2 8.5 4.5 6z',
    className: 'text-danger',
  },
};
export const markerLabel = (m: Marker) =>
  `${shortTime(m.tick)} · ${m.text}${m.more ? ` (and ${m.more} more ${m.more === 1 ? 'edit' : 'edits'})` : ''}`;

interface Props {
  tick: number;
  end: number;
  playing: boolean;
  speed: Speed;
  onPlay: () => void;
  onSpeed: (s: Speed) => void;
  onSeek: (tick: number) => void;
  markers: readonly Marker[];
  onMarker: (m: Marker) => void;
}

export function Timeline({ tick, end, playing, speed, onPlay, onSpeed, onSeek, markers, onMarker }: Props) {
  const [drag, setDrag] = useState<number | null>(null); // where the thumb is while it's held
  const [focus, setFocus] = useState(0); // the marker that takes Tab
  const [tip, setTip] = useState<Marker | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const last = useRef(0);
  const trailing = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(trailing.current), []);
  const scrub = (t: number) => {
    setDrag(t);
    clearTimeout(trailing.current);
    const wait = last.current + THROTTLE_MS - performance.now();
    const go = () => {
      last.current = performance.now();
      onSeek(t);
    };
    if (wait <= 0) go();
    else trailing.current = setTimeout(go, wait); // the last position always lands
  };
  const release = () => {
    if (drag === null) return;
    clearTimeout(trailing.current);
    onSeek(drag);
    setDrag(null);
  };
  const shown = drag ?? tick;
  const frac = end > 0 ? shown / end : 0;
  const weeks = Math.floor(end / TICKS_PER_WEEK);
  const every = Math.ceil((weeks + 1) / LABELS);
  const at = (t: number): CSSProperties => ({
    left: `calc(${t / end} * (100% - var(--thumb)) + var(--thumb) / 2)`,
  });

  return (
    <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1 max-sm:grid-cols-[auto_auto_1fr]">
      <div className="flex items-center gap-1">
        <IconButton label="Go to the start" onClick={() => onSeek(0)}>
          <Glyph d="M7 5v14M18 5l-9 7 9 7z" />
        </IconButton>
        <IconButton label={playing ? 'Pause' : 'Play'} onClick={onPlay}>
          <Glyph d={playing ? 'M8 5v14M16 5v14' : 'M7 4.5v15l12-7.5z'} />
        </IconButton>
        <label className="relative">
          <span className="sr-only">Speed</span>
          <select
            value={speed}
            onChange={(e) => onSpeed(Number(e.currentTarget.value) as Speed)}
            className={cx(
              'h-10 cursor-pointer appearance-none rounded-md border border-hairline bg-surface-2 px-2.5 text-sm',
              'font-semibold text-text-1 tabular-nums outline-offset-2 hover:bg-surface-3 pointer-coarse:min-h-11',
              'focus-visible:outline-2 focus-visible:outline-accent-strong',
            )}
          >
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s}×
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="relative pt-5 pb-4 max-sm:col-span-3 max-sm:row-start-2">
        {markers.length > 0 && (
          <div
            ref={strip}
            role="toolbar"
            aria-label="Events"
            className="absolute inset-x-0 top-0 h-5"
            onKeyDown={(e) => {
              const last = markers.length - 1;
              const to = { ArrowLeft: focus - 1, ArrowRight: focus + 1, Home: 0, End: last }[e.key];
              if (to === undefined) return;
              e.preventDefault(); // not the page's seek keys
              const i = Math.min(last, Math.max(0, to));
              setFocus(i);
              (strip.current!.children[i] as HTMLElement).focus();
            }}
          >
            {markers.map((m, i) => (
              <button
                key={i}
                type="button"
                tabIndex={i === Math.min(focus, markers.length - 1) ? 0 : -1}
                aria-label={markerLabel(m)}
                className={cx(
                  'absolute top-0 grid size-5 -translate-x-1/2 cursor-pointer place-items-center rounded-xs',
                  'outline-offset-1 hover:bg-surface-3 focus-visible:outline-2 focus-visible:outline-accent-strong',
                  MARKS[m.kind].className,
                )}
                style={at(m.tick)}
                onClick={() => {
                  setFocus(i);
                  onMarker(m);
                }}
                onPointerEnter={() => setTip(m)}
                onPointerLeave={() => setTip(null)}
                onFocus={() => setTip(m)}
                onBlur={() => setTip(null)}
              >
                <MarkGlyph kind={m.kind} />
              </button>
            ))}
          </div>
        )}
        {tip && (
          <div
            aria-hidden
            className={cx(
              'pointer-events-none absolute bottom-full mb-1 rounded-sm bg-text-1 px-2 py-1 text-xs whitespace-nowrap',
              'text-land shadow-e2', // as the Tooltip
              tip.tick / end < 0.2
                ? '-translate-x-2'
                : tip.tick / end > 0.8
                  ? '-translate-x-full translate-x-2'
                  : '-translate-x-1/2',
            )}
            style={at(tip.tick)}
          >
            {markerLabel(tip)}
          </div>
        )}
        <input
          type="range"
          aria-label="Replay time"
          aria-valuetext={timeOf(shown)}
          min={0}
          max={end}
          step={TICKS_PER_DAY / 20}
          value={shown}
          onChange={(e) => scrub(e.currentTarget.valueAsNumber)}
          onPointerUp={release}
          onKeyUp={release}
          onBlur={release}
          // The page's keys skip a focused input, so the slider handles them itself (D-119)
          onKeyDown={(e) => {
            const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
            if (dir) {
              e.preventDefault();
              onSeek(tick + dir * (e.shiftKey ? TICKS_PER_WEEK : TICKS_PER_DAY));
            } else if (e.key === ' ') {
              e.preventDefault();
              onPlay();
            }
          }}
          className="slider"
          style={{ '--val': `${frac * 100}%` } as CSSProperties}
        />
        <div aria-hidden className="absolute inset-x-0 bottom-0 h-4 text-xs text-text-3 tabular-nums">
          {Array.from({ length: weeks + 1 }, (_, w) => (
            <span
              key={w}
              className={cx(
                'absolute top-0 -translate-x-1/2 border-l border-hairline pl-0.5',
                w % every ? 'h-1.5' : 'h-4',
              )}
              style={at(w * TICKS_PER_WEEK)}
            >
              {w % every ? '' : `W${w + 1}`}
            </span>
          ))}
        </div>
      </div>
      <output
        aria-live="off"
        className="text-sm whitespace-nowrap text-text-2 tabular-nums max-sm:justify-self-end"
      >
        {timeOf(shown)}
      </output>
    </div>
  );
}

export function MarkGlyph({ kind }: { kind: MarkerKind }) {
  return (
    <svg aria-hidden viewBox="0 0 12 12" className="size-3" fill="currentColor">
      <path d={MARKS[kind].d} />
    </svg>
  );
}

/** A transport glyph in the 24-unit box (D-53). */
function Glyph({ d }: { d: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinejoin="round"
    >
      <path d={d} />
    </svg>
  );
}
