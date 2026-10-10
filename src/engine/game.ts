// The game controller (CORE-005, tech spec §4): the one object React talks to. It owns the world, the command log,
// the speed and the loop. It keeps no React state, so ticking never re-renders anything.
import { CITIES } from '@/content/cities';
import { applyCommand } from '@/sim/commands';
import { runEnded } from '@/sim/progression';
import { step } from '@/sim/step';
import type { CityConfig, Command, ModeRules, SimEvent, World } from '@/sim/types';
import { createWorld } from '@/sim/world';
import { createHudStore, type HudStore } from './hud-store';
import { MAX_TICKS_PER_FRAME, rafClock, startLoop, TICK_MS, type Clock } from './loop';
import type { PerfOverlay } from './perf-overlay';

/** The game offers 1×, 2× and 4×; the replay viewer also 0.5×, 8× and 16× (REPLAY-004). */
export type Speed = 0 | 0.5 | 1 | 2 | 4 | 8 | 16;

/**
 * Draws the world. `alpha` (0–1) is how far real time has got from the last tick towards the next; `dt` is the real
 * seconds since the previous frame, for animation that runs even while paused. `events` are the ones since the last
 * frame, for render-only effects (boarding, deliveries).
 */
export interface Renderer {
  draw(world: Readonly<World>, alpha: number, dt: number, events?: readonly SimEvent[]): void;
}

type Visibility = Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;

export interface GameOptions {
  cityId: string;
  /** The city itself, when it isn't one of the game's: a map being playtested in the City Creator (CITY-005). */
  city?: CityConfig;
  rules: ModeRules;
  seed: number;
  renderer?: Renderer;
  /** Pause when the tab is hidden (a player setting, read each time the tab hides). Default on. */
  autoPause?: () => boolean;
  /** A saved run to carry on from (PERSIST-003). The world is used as it is, so pass one nobody else holds. */
  from?: { world: World; log: readonly { tick: number; cmd: Command }[] };
  /**
   * Replay mode (REPLAY-004): called before each tick with the world, it gives that tick's commands in place of the
   * player's, or null where the replay ends. A world waiting on an upgrade steps too, since the log holds the pick.
   */
  script?: (w: Readonly<World>) => readonly Command[] | null;
  /** Gets each frame's timings (PERF-001). Without it, nothing is timed. */
  perf?: Pick<PerfOverlay, 'frame'>;
  /** The least time between frames, ms, read every frame (Battery's 30 fps, PERF-005). Default none. */
  minFrameMs?: () => number;
  /** Tests pass fakes for these. */
  clock?: Clock;
  doc?: Visibility;
}

export interface Game {
  readonly world: Readonly<World>;
  /** Every command queued, with the tick it was applied at: enough to replay the run from its seed. */
  readonly log: readonly { tick: number; cmd: Command }[];
  readonly speed: Speed;
  readonly paused: boolean;
  /** What the HUD reads, through `useHud` (CORE-006). */
  readonly hud: HudStore;
  queue(cmd: Command): void;
  setSpeed(speed: Speed): void;
  pause(): void;
  resume(): void;
  /** Called once per frame with that frame's events, if there were any. Returns an unsubscribe function. */
  onEvents(fn: (events: readonly SimEvent[]) => void): () => void;
  /** Runs `n` ticks now, whatever the speed (test hook). */
  stepTicks(n: number): void;
  /** Carries on from `w` instead: a replay seek (REPLAY-004). Events not yet handed out are dropped. */
  setWorld(w: World): void;
  dispose(): void;
}

const NO_COMMANDS: readonly Command[] = [];
const EPS = 1e-6; // ms: summed frame times land a hair under whole ticks, which would drop one every few seconds

export function createGame(opts: GameOptions): Game {
  const city = opts.city ?? CITIES[opts.cityId];
  if (!city) throw new Error(`Unknown city "${opts.cityId}"`);
  const {
    renderer,
    autoPause = () => true,
    clock = rafClock,
    doc = document,
    perf,
    script,
    minFrameMs,
  } = opts;
  let world = opts.from?.world ?? createWorld(opts.seed, city, opts.rules);
  const log: { tick: number; cmd: Command }[] = [...(opts.from?.log ?? [])];
  const listeners = new Set<(events: readonly SimEvent[]) => void>();
  let events: SimEvent[] = [];
  let speed: Speed = 1;
  let paused = false;
  let acc = 0; // game time not yet turned into ticks, in ms
  const hud = createHudStore(
    () => world,
    () => ({ speed, paused }),
  );
  // Speed and pause show on the HUD at once: the player just pressed the button.
  const control = (s: Speed, p: boolean) => {
    speed = s;
    paused = p;
    hud.publish();
  };

  const flush = () => {
    if (!events.length) return;
    const batch = events;
    events = [];
    for (const fn of listeners) fn(batch);
  };

  // Only a running world takes game time: waiting for an upgrade pick or over, alpha holds, so nothing drawn
  // between ticks creeps forward and snaps back each frame. A replay's log makes the pick, so it moves on.
  const moving = () => world.status === 'running' || (!!script && world.status === 'awaitingUpgrade');
  /** One tick; false if the world couldn't move on (over, waiting on a pick, or at the replay's end). */
  const advance = () => {
    const cmds = moving() && (script ? script(world) : NO_COMMANDS);
    if (!cmds) return false;
    const at = world.tick;
    step(world, cmds, events);
    return world.tick !== at;
  };

  const loop = startLoop(
    clock,
    (ms) => {
      const t0 = perf ? performance.now() : 0;
      if (!paused && moving()) acc += ms * speed;
      let n = 0;
      while (acc >= TICK_MS - EPS && n < MAX_TICKS_PER_FRAME && advance()) {
        acc -= TICK_MS;
        n++;
      }
      // A backlog past the guard is dropped to stay responsive.
      if (acc >= TICK_MS - EPS) acc = 0;
      const t1 = perf ? performance.now() : 0;
      renderer?.draw(world, Math.max(0, acc) / TICK_MS, ms / 1000, events);
      if (perf) perf.frame(ms, t1 - t0, n, performance.now() - t1);
      hud.frame(ms, events);
      flush();
    },
    minFrameMs,
  );

  const onVisibility = () => {
    if (doc.visibilityState === 'hidden' && autoPause()) control(speed, true);
    loop.resync(); // the frames missed while hidden are not game time
  };
  doc.addEventListener('visibilitychange', onVisibility);

  return {
    get world() {
      return world;
    },
    log,
    get speed() {
      return speed;
    },
    get paused() {
      return paused;
    },
    hud,
    // Applied at once, at the current tick: the same result as applying it before the next tick's systems, which
    // is what a replay does, and the player sees it a frame sooner. Paused or not makes no difference.
    queue(cmd) {
      log.push({ tick: world.tick, cmd });
      if (!runEnded(world)) applyCommand(world, cmd, events);
    },
    setSpeed: (s) => control(s, paused),
    pause: () => control(speed, true),
    resume: () => control(speed, false),
    onEvents(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    stepTicks(n) {
      for (let i = 0; i < n && advance(); i++);
      hud.publish();
      flush();
    },
    setWorld(w) {
      world = w;
      acc = 0;
      events = [];
      hud.publish();
    },
    dispose() {
      loop.stop();
      doc.removeEventListener('visibilitychange', onVisibility);
      listeners.clear();
    },
  };
}
