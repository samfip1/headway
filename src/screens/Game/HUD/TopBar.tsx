// The top bar (UI-010, design spec §9 B): the clock top left, the speed control and the Pulse button top right, and
// the crowding alert under the score (ScoreCounter). Space pauses and resumes; [ and ] step along the speed control.
import { type ReactNode, useRef } from 'react';
import { useGame, useHud } from '@/app/GameContext';
import { useShortcuts } from '@/app/shortcuts';
import { CROWD_WARN_LEVELS, DAYS_PER_WEEK } from '@/content/balance';
import type { Speed } from '@/engine/game';
import type { TideDial } from '@/engine/hud-store';
import type { Id } from '@/sim/types';
import { cx } from '@/ui/cx';
import { Segmented } from '@/ui/Segmented';
import { Symbol } from '@/ui/Symbol';
import { Tooltip } from '@/ui/Tooltip';
import { PULSE_ID } from '../PulsePanel';
import { CHIP, Island, PRESS } from './Islands';
import { panelId, toggleLook } from './PanelToggle';

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const [WARN, DANGER] = CROWD_WARN_LEVELS;

/** An arc from 12 o'clock, clockwise, `frac` of the way round a faint track of its own colour. */
function Ring({ frac, width = 2.5, className }: { frac: number; width?: number; className?: string }) {
  const circle = { cx: 10, cy: 10, r: 7, fill: 'none', stroke: 'currentColor', strokeWidth: width };
  return (
    <svg width={20} height={20} viewBox="0 0 20 20" aria-hidden className={cx('shrink-0', className)}>
      <circle {...circle} strokeOpacity={0.25} />
      <circle {...circle} pathLength={1} strokeDasharray={`${frac} 1`} transform="rotate(-90 10 10)" />
    </svg>
  );
}

/**
 * Living City's day as a ring from dawn at 12 o'clock (TIDES-003): a dot for now, and the next rush in amber, as a
 * tick where it starts while it's one part of the day away and as an arc while it's on.
 */
function TideRing({ tide }: { tide: TideDial }) {
  const circle = { cx: 10, cy: 10, r: 7, fill: 'none', stroke: 'currentColor', strokeWidth: 2.5 };
  const turn = (f: number, from = 0) => `rotate(${(f % 1) * 360 + from} 10 10)`;
  return (
    <svg width={20} height={20} viewBox="0 0 20 20" aria-hidden className="shrink-0 text-text-2">
      <circle {...circle} strokeOpacity={0.25} />
      {tide.rush &&
        (tide.soon ? (
          <line
            x1={10}
            y1={1}
            x2={10}
            y2={6}
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            transform={turn(tide.from)}
            className="text-accent"
          />
        ) : (
          <circle
            {...circle}
            pathLength={1}
            strokeDasharray={`${tide.to - tide.from} 1`}
            transform={turn(tide.from, -90)}
            className="text-accent"
          />
        ))}
      <circle cx={10} cy={3} r={2} fill="currentColor" transform={turn(tide.at)} className="text-text-1" />
    </svg>
  );
}

/** Day and week, with a dial for how far through the week it is, or through the day with Living City on. */
export function Clock() {
  const week = useHud((s) => s.week);
  const day = useHud((s) => s.day);
  const tide = useHud((s) => s.tide);
  return (
    <Island className="flex min-h-10 items-center gap-2 text-sm whitespace-nowrap tabular-nums pointer-coarse:min-h-11">
      {tide ? <TideRing tide={tide} /> : <Ring frac={(day + 1) / DAYS_PER_WEEK} className="text-text-2" />}
      {/* Upright phones stack the rush under the day, so the island grows down, not across */}
      <span className="flex gap-2 group-data-[layout=portrait]/hud:grid group-data-[layout=portrait]/hud:gap-0">
        <span>
          {DAYS[day]}, Week {week}
        </span>
        {tide?.rush && (
          <span className="text-text-2 group-data-[layout=landscape]/hud:sr-only group-data-[layout=portrait]/hud:text-xs">
            {tide.soon ? `${tide.rush} soon` : tide.rush}
          </span>
        )}
      </span>
    </Island>
  );
}

type Choice = 'pause' | '1' | '2' | '4' | '8';
const OPTIONS = [
  { value: 'pause', label: <Symbol kind="pause" size={16} label="Pause" /> },
  { value: '1', label: '1×' },
  { value: '2', label: '2×' },
  { value: '4', label: '4×' },
  { value: '8', label: '8×' }, // Zen only (rules.maxSpeed, MODE-002)
] as const;

/** The speed control; Zen puts its own controls under it (MODE-002). */
export function SpeedControl({ hidden, children }: { hidden: boolean; children?: ReactNode }) {
  const game = useGame();
  const options = OPTIONS.filter((o) => o.value !== '8' || game.world.rules.maxSpeed === 8);
  const CHOICES = options.map((o) => o.value);
  const value = useHud((s) => (s.paused ? 'pause' : String(s.speed))) as Choice;
  const set = (v: Choice) => {
    if (v === 'pause') return game.pause();
    game.setSpeed(Number(v) as Speed);
    game.resume();
  };
  const now = (): Choice => (game.paused ? 'pause' : (String(game.speed) as Choice));
  const step = (d: number) =>
    set(CHOICES[Math.min(CHOICES.length - 1, Math.max(0, CHOICES.indexOf(now()) + d))]!);
  useShortcuts({
    pause: () => (game.paused ? game.resume() : game.pause()),
    slower: () => step(-1),
    faster: () => step(1),
  });
  return (
    <Island id={panelId('speed')} hidden={hidden} dense className="group-data-[layout=landscape]/hud:p-0">
      <Segmented
        label="Speed"
        hideLabel
        options={options}
        value={value}
        onChange={set}
        className="justify-items-center"
      />
      {children}
    </Island>
  );
}

/** "2 stations crowding", with the worst timer as a growing arc. Each click shows the next station. */
export function AlertChip({ onShow }: { onShow: (station: Id) => void }) {
  const { hud } = useGame();
  const n = useHud((s) => s.crowding.length);
  // In twentieths, so the arc steps visibly without a re-render every tick.
  const worst = useHud((s) => Math.ceil(Math.max(0, ...s.crowding.map((c) => c.crowd)) * 20) / 20);
  const next = useRef(0);
  if (!n) return null;
  return (
    <Tooltip content="Show the next one">
      <button
        type="button"
        data-island
        data-level={worst >= DANGER ? 'danger' : worst >= WARN ? 'warning' : 'filling'}
        onClick={() => {
          const all = hud.getSnapshot().crowding;
          if (all.length) onShow(all[next.current++ % all.length]!.station);
        }}
        className={cx(CHIP, PRESS, 'pointer-events-auto bg-surface-1 shadow-e1')}
      >
        <Ring
          frac={worst}
          width={worst >= DANGER ? 3.5 : 2.5}
          className={worst >= DANGER ? 'text-danger' : worst >= WARN ? 'text-warning' : 'text-text-2'}
        />
        {/* Landscape phones have one row for everything, so only the number shows there */}
        <span>
          {n}
          <span className="group-data-[layout=landscape]/hud:sr-only">
            {n === 1 ? ' station' : ' stations'} crowding
          </span>
        </span>
      </button>
    </Tooltip>
  );
}

/** Shows and hides Metro Pulse with its panel (PULSE-005); P does the same. */
export function PulseToggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <Island dense>
      <Tooltip content="How the network is doing" kbd="P" side="bottom">
        <button
          type="button"
          aria-expanded={on}
          aria-controls={PULSE_ID}
          onClick={onToggle}
          className={toggleLook(on)}
        >
          Pulse
        </button>
      </Tooltip>
    </Island>
  );
}
