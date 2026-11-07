// The game-over screen (UI-015, design spec §9F). The simulation has already stopped. The canvas greys the map and
// rings the station that couldn't cope (render/layers/game-over.ts), the camera pulls out to the whole network clear
// of this panel, and then the panel comes in a piece at a time: headline, the score counting up, the stats, the
// actions. It all takes about 2 s, and under reduced motion it shows the end state at once. A modal <dialog> over a
// see-through backdrop: the map stays in view, the HUD behind it is inert, and Esc does nothing. Every value comes
// from `world.over`; Play again and Menu are the parent's.
import { type ReactNode, type RefObject, useEffect, useId, useRef, useState } from 'react';
import { useGame } from '@/app/GameContext';
import { play } from '@/audio/engine';
import { SWELL } from '@/audio/sounds';
import { reducedMotion } from '@/app/nav';
import { FX_S } from '@/content/balance';
import { CITIES } from '@/content/cities';
import type { Posted } from '@/features/daily/leaderboard';
import { seedLink, share, shareText } from '@/features/share/result';
import type { GameRecord } from '@/persist/records';
import { bboxOf, type Box, type Camera, inset } from '@/render/camera';
import { LINE_NAMES } from '@/render/line-styles';
import { TICKS_PER_DAY, TICKS_PER_WEEK } from '@/sim/clock';
import { DISTRICT_NAMES, stationName } from '@/sim/names';
import { evaluate } from '@/sim/objectives';
import { efficiency } from '@/sim/stats';
import type { World } from '@/sim/types';
import { Badge } from '@/ui/Badge';
import { Button } from '@/ui/Button';
import { cssMs, cssVar, cx } from '@/ui/cx';
import { LineSwatch, SWATCH } from '@/ui/LineSwatch';
import { Symbol } from '@/ui/Symbol';
import { percent } from './Game/HUD/ScoreCounter';
import { Analytics } from './GameOver/Analytics';

/** CSS px kept clear round the network when the camera frames it beside the panel. */
const CLEAR_PX = 32;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** How long a run lasted, "9 weeks 3 days"; whole days, so a run ended in its first day lasted "0 days". */
export function formatDuration(ticks: number): string {
  const weeks = Math.floor(ticks / TICKS_PER_WEEK);
  const days = Math.floor((ticks % TICKS_PER_WEEK) / TICKS_PER_DAY);
  return weeks
    ? days
      ? `${plural(weeks, 'week')} ${plural(days, 'day')}`
      : plural(weeks, 'week')
    : plural(days, 'day');
}

/** The map is framed in whichever part the panel leaves bigger: above it (along the bottom) or left of it (docked right). */
function clearOf(panel: DOMRect, camera: Camera) {
  const { w, h } = camera;
  const none = { top: 0, right: 0, bottom: 0, left: 0 };
  camera.pad = inset(
    CLEAR_PX,
    panel.top * w >= panel.left * h ? { ...none, bottom: h - panel.top } : { ...none, right: w - panel.left },
  );
}

/** Fades and lifts `el` in, after `delay` ms; resolves when it is in. */
function reveal(el: HTMLElement | undefined, delay = 0) {
  if (!el) return;
  el.style.opacity = ''; // hidden until now; the animation's backwards fill covers the delay
  return el.animate(
    [
      { opacity: 0, translate: '0 8px' },
      { opacity: 1, translate: '0 0' },
    ],
    {
      duration: cssMs('--dur-base'),
      delay,
      easing: cssVar('--ease-enter'),
      fill: 'backwards',
    },
  ).finished;
}

/** The panel's first line: how the run ended. The announcer says it too (A11Y-004). */
export function headlineOf(world: Readonly<World>): string {
  const { result, cause } = world.over!;
  const station = world.stations.find((s) => s.id === cause);
  return result === 'won'
    ? 'Challenge complete.'
    : result === 'outOfTime'
      ? 'Out of time.'
      : station
        ? `${stationName(world.seed, station)} couldn't cope.`
        : world.rules.gameOver
          ? "The network couldn't cope."
          : 'Run ended.'; // Endless: the player ended it
}

interface Props {
  camera: RefObject<Camera | null>;
  /** What recordGame said about this run, and the titles of achievements earned at its end (PROG-007). */
  record: GameRecord & { achieved?: readonly string[] };
  onPlayAgain: () => void;
  onMenu: () => void;
  /** What Share links to: the run's seed, or the challenge it was (DAILY-003). */
  link?: string;
  /** Opens this run's replay at its Breakdown chapter (REPLAY-005). Absent until the replay is kept: the button is
   *  there from the start, disabled, so the panel the map is framed against keeps its size. */
  onWatch?: () => void;
  /** A City Creator playtest (CITY-005): it keeps no replay and its map isn't one of the game's, so there's nothing
   *  to watch or share, and Menu goes back to the editor. */
  playtest?: boolean;
  /** Posts a challenge run to the leaderboard (DAILY-004), when the player asks: only where the build has one. */
  onPost?: () => Promise<Posted>;
}

/** What a post came to, in a line. */
const postedText = (p: Posted) =>
  p.ok
    ? `Posted. You're ${p.rank} of ${p.total}.`
    : p.later
      ? "You're offline. It'll be posted next time you open Daily Dispatch."
      : `Not posted: ${p.error}.`;

export function GameOver({
  camera: cameraRef,
  record,
  link,
  onPlayAgain,
  onMenu,
  onWatch,
  playtest,
  onPost,
}: Props) {
  const [posted, setPosted] = useState<Posted | 'posting' | null>(null);
  const { world } = useGame();
  const over = world.over!;
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const score = useRef<HTMLSpanElement>(null);
  const again = useRef<HTMLButtonElement>(null);
  const [said, setSaid] = useState<{ text: string } | null>(null); // "Copied", in place of "Share" (a new object restarts the timer)
  useEffect(() => {
    const t = said && setTimeout(() => setSaid(null), cssMs('--hold-notice'));
    return () => clearTimeout(t ?? undefined);
  }, [said]);
  const onShare = async () => {
    const how = await share(
      shareText(world.city.name, over.score, formatDuration(over.ticks)),
      link ?? seedLink(world.cityId, world.seed),
    );
    const text = how === 'copied' ? 'Copied' : how === 'failed' ? "Couldn't copy" : null;
    if (text) setSaid({ text });
  };

  const station = (sid: number | null) => world.stations.find((s) => s.id === sid);
  // Stations are never removed, so every id here has its station.
  const busiest = over.busiest.flatMap((sid) => station(sid) ?? []);
  const headline = headlineOf(world);
  const goal = evaluate(world); // a challenge's, met or not
  const lost = world.rules.overflow === 'giveUp' ? world.stats.lost : null;

  useEffect(() => {
    const d = dialog.current!;
    const camera = cameraRef.current!; // the game's, set before the game that can end
    d.showModal();
    again.current!.focus({ preventScroll: true }); // the browsers differ on what a dialog focuses by itself
    const steps = [...d.querySelectorAll<HTMLElement>('[data-step]')];
    const fit = () => clearOf(d.getBoundingClientRect(), camera);
    fit();
    addEventListener('resize', fit);
    const box: Box = { x0: 0, y0: 0, x1: 0, y1: 0 };
    const network = bboxOf(world.stations, box);
    if (reducedMotion()) {
      if (network) void camera.glide(network, 0);
      return () => removeEventListener('resize', fit);
    }

    let live = true;
    let raf = 0;
    const count = cssMs('--dur-count');
    const countUp = () =>
      new Promise<void>((done) => {
        const start = performance.now();
        const frame = (now: number) => {
          const t = Math.min(1, (now - start) / count);
          score.current!.textContent = Math.round(over.score * (1 - (1 - t) ** 3)).toLocaleString();
          raf = t < 1 ? requestAnimationFrame(frame) : 0;
          if (t === 1) done();
        };
        raf = requestAnimationFrame(frame);
      });
    for (const el of [d, ...steps]) el.style.opacity = '0';
    score.current!.textContent = '0';
    // Freeze (the simulation already has), grey and ring, pull out, then the panel a piece at a time.
    void (async () => {
      await new Promise((r) => setTimeout(r, FX_S.grey * 1000));
      if (live && network) await camera.glide(network, cssMs('--dur-epic') / 1000);
      if (!live) return;
      const [title, total, ...rest] = steps;
      await Promise.all([reveal(d), reveal(title)]);
      if (!live) return;
      await Promise.all([reveal(total), countUp()]);
      if (!live) return;
      // A new city or an achievement: the falling pad is over by now
      if (record.unlocked.length || record.achieved?.length) play('swell', SWELL.upgrade);
      await Promise.all(rest.map((el, i) => reveal(el, i * cssMs('--dur-stagger'))));
    })();
    return () => {
      live = false;
      cancelAnimationFrame(raf);
      removeEventListener('resize', fit);
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once: the run is over and nothing here changes
  }, []);

  const riders = (sid: number) => {
    const st = world.stats.stations[sid];
    return st ? st.delivered + st.spawned : 0;
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-score`}
      onCancel={(e) => e.preventDefault()}
      // The browser closed it anyway (a second Esc in Chromium): the run is still over.
      onClose={() => dialog.current?.isConnected && dialog.current.showModal()}
      className={
        'pointer-events-auto mx-auto mt-auto mb-0 max-h-[85dvh] w-full max-w-3xl overflow-auto rounded-t-xl border ' +
        'border-hairline bg-surface-2 p-0 text-base text-text-1 shadow-e3 backdrop:bg-transparent ' +
        'short:my-0 short:mr-0 short:ml-auto short:h-full short:max-h-none short:w-sm short:rounded-none ' +
        'short:rounded-l-xl'
      }
    >
      {/* On a phone on its side (390 px high or less) everything sits closer, so it fits without scrolling */}
      <div
        className={
          '@container grid gap-5 px-6 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-center ' +
          'short:gap-3 short:pt-4 short:pr-[max(1rem,env(safe-area-inset-right))] ' +
          'short:pb-[max(1rem,env(safe-area-inset-bottom))] short:pl-4'
        }
      >
        <h2
          id={`${id}-title`}
          data-step
          className="font-display text-2xl font-bold @lg:text-3xl short:text-xl"
        >
          {headline}
        </h2>
        <p id={`${id}-score`} data-step className="grid justify-items-center gap-1">
          <span
            aria-hidden
            ref={score}
            className="font-display text-3xl font-bold tabular-nums short:text-2xl"
          >
            {over.score.toLocaleString()}
          </span>
          <span className="sr-only">{over.score.toLocaleString()}</span>
          <span className="flex items-center gap-2 text-sm text-text-2">
            passengers delivered
            {record.isNewBest && over.score > 0 && <Badge tone="accent">New best</Badge>}
          </span>
          {goal && <span className="text-sm text-text-2 tabular-nums">{goal.label}</span>}
          {lost !== null && (
            <span className="text-sm text-text-2 tabular-nums">
              {`${percent(efficiency(world.stats))} got where they were going; ${lost.toLocaleString()} gave up waiting`}
            </span>
          )}
        </p>
        {record.unlocked.length > 0 && (
          // The cities this game opened (MAP-004), with the high swell as it shows
          <p data-step className="flex flex-wrap items-center justify-center gap-2 text-sm">
            <Badge tone="success">New city</Badge>
            {`${record.unlocked.map((id) => CITIES[id]!.name).join(' and ')} ${record.unlocked.length === 1 ? 'is' : 'are'} open now. Find ${record.unlocked.length === 1 ? 'it' : 'them'} in City Select.`}
          </p>
        )}
        {!!record.achieved?.length && (
          <p data-step className="flex flex-wrap items-center justify-center gap-2 text-sm">
            <Badge tone="accent">{record.achieved.length === 1 ? 'Achievement' : 'Achievements'}</Badge>
            {record.achieved.join(', ')}
          </p>
        )}
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 border-y border-hairline py-4 text-left short:gap-y-2 short:py-3 @lg:grid-cols-[auto_1fr_1fr]">
          <Part title="Duration" className="col-span-2 @lg:col-span-1">
            <p className="text-lg font-semibold tabular-nums">{formatDuration(over.ticks)}</p>
          </Part>
          <Part title="Busiest stations">
            <ol className="grid gap-1 text-sm">
              {busiest.map((s) => (
                <li key={s.id} className="flex items-center gap-2">
                  <Symbol kind={s.symbol} size={14} label={DISTRICT_NAMES[s.symbol]} />
                  <span className="min-w-0 flex-1 truncate">{stationName(world.seed, s)}</span>
                  <span className="text-text-2 tabular-nums">
                    {riders(s.id).toLocaleString()}
                    <span className="sr-only"> passengers</span>
                  </span>
                </li>
              ))}
            </ol>
          </Part>
          <Part title="Most-used lines">
            {over.topLines.length ? (
              <ol className="grid gap-1 text-sm">
                {over.topLines.map(({ line, share }) => {
                  const l = world.lines.find((x) => x.id === line);
                  return (
                    <li key={line} className="flex items-center gap-2">
                      {l && <LineSwatch slot={l.slot} length={SWATCH} className="h-3 w-7 shrink-0" />}
                      <span className="min-w-0 flex-1 truncate">
                        {l ? LINE_NAMES[l.slot] : 'A removed line'}
                      </span>
                      <span className="text-text-2 tabular-nums">{`${Math.round(share * 100)}\u00a0%`}</span>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="text-sm text-text-3">No lines built</p>
            )}
          </Part>
        </div>
        <div data-step className="-mt-4 short:-mt-2">
          <Analytics world={world} />
        </div>
        <div data-step className="flex flex-wrap justify-center gap-2">
          {!playtest && (
            <Button disabled={!onWatch} onClick={onWatch}>
              Watch replay
            </Button>
          )}
          <Button ref={again} variant="primary" onClick={onPlayAgain}>
            Play again
          </Button>
          {/* A custom map has no seed link: only one it's given (CITY-008) */}
          {!playtest && (link || Object.hasOwn(CITIES, world.cityId)) && (
            <Button onClick={() => void onShare()}>{said?.text ?? 'Share'}</Button>
          )}
          {onPost && (
            <Button
              disabled={posted !== null}
              onClick={() => {
                setPosted('posting');
                void onPost().then(setPosted);
              }}
            >
              {posted === null ? 'Post score' : posted === 'posting' ? 'Posting…' : 'Posted'}
            </Button>
          )}
          <Button onClick={onMenu}>{playtest ? 'Back to editor' : 'Menu'}</Button>
        </div>
        {posted !== null && posted !== 'posting' && (
          <p role="status" className="-mt-2 text-center text-sm text-text-2">
            {postedText(posted)}
          </p>
        )}
        <p role="status" className="sr-only">
          {said?.text}
        </p>
      </div>
    </dialog>
  );
}

/** One of the stats, named by its heading. */
function Part({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section data-step aria-labelledby={id} className={cx('grid content-start gap-1', className)}>
      <h3 id={id} className="text-micro text-text-3 uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}
