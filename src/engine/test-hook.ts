// window.__hw: lets browser tests drive a game deterministically (tech spec §9). Dev and test builds only; in a
// production build HOOK is false at compile time and all of this is removed.
import type { ReplayFile } from '@/features/replay/format';
import type { Camera } from '@/render/camera';
import type { View } from '@/render/renderer';
import type { Hit } from '@/input/hit';
import * as idb from '@/persist/idb';
import { hashWorld } from '@/sim/hash';
import type { CityConfig, Command, World } from '@/sim/types';
import type { Game } from './game';
import type { PerfOverlay } from './perf-overlay';

export const HOOK = import.meta.env.DEV || import.meta.env.VITE_TEST_HOOK === '1';

interface TestHook {
  ready: true;
  /** Event listeners on long-lived targets (window, document, media queries…) right now, for leak tests (UI-007). */
  listeners: number;
  /** Animation frames requested and not yet run or cancelled: a game loop left running shows up here. */
  readonly frames: number;
  /** Makes the current screen throw while rendering, to test crash recovery (set by App). */
  crash?: () => void;
  game?: Game;
  /** What the last press on the map hit (INPUT-002). */
  lastHit?: Hit;
  /** The map camera of the current game screen. */
  camera?: Camera;
  /** The City Creator's draft and what is picked on it (CITY-001). */
  editor?: { draft(): CityConfig; selection(): unknown };
  /** The renderer's view: hover and selection (CANVAS-005). */
  view?: View;
  /** The performance overlay, with `?perf`: the game hands it each frame's timings (PERF-001, PERF-002). */
  perf?: PerfOverlay;
  queue?: (cmd: Command) => void;
  stepTicks?: (n: number) => void;
  world?: () => Readonly<World>;
  /** hashWorld of the current world (CORE-004), to compare with Node in tests. */
  hash?: () => string;
  /** The IndexedDB wrapper, for storage round trips in real browsers (PERSIST-002). */
  idb: typeof idb;
  /** Plays a replay in this browser, to compare with Node (REPLAY-002): the final world's hash… */
  replayHash: (file: ReplayFile) => Promise<string>;
  /** …or every tick's, to find where two runs part. */
  replayTrace: (file: ReplayFile) => Promise<string[]>;
}

declare global {
  interface Window {
    __hw?: TestHook;
  }
}

/** Puts the hook on the window at startup. Tests wait for `ready` before driving the app. */
export function installTestHook(): void {
  if (!HOOK) return;
  const pending = new Set<number>();
  const runner = () => import('@/features/replay/runner'); // its own chunk, as the replay screen will load it
  const hw: TestHook = {
    ready: true,
    listeners: 0,
    idb,
    replayHash: async (file) => hashWorld((await runner()).runReplay(file)),
    replayTrace: async (file) => (await runner()).traceReplay(file),
    get frames() {
      return pending.size;
    },
  };
  window.__hw = hw;

  // Count listeners the way the DOM keeps them: one per target, type, function and capture flag, so adding the
  // same one twice or removing one that isn't there changes nothing. Only targets that outlive a screen count:
  // a listener on an element goes when the element does (React never removes the ones it puts on dialogs and
  // popovers), so it can't pile up. `once` and `signal` listeners can go without a remove call, so they don't
  // count either.
  type Opts = boolean | AddEventListenerOptions | undefined;
  const regs = new WeakMap<EventTarget, WeakMap<object, Set<string>>>();
  const keyOf = (type: string, o: Opts) => `${type}/${typeof o === 'boolean' ? o : !!o?.capture}`;
  const proto = EventTarget.prototype;
  const { addEventListener: add, removeEventListener: remove } = proto;
  // A bare `addEventListener(...)` call has no receiver; the browser takes it as `window`, and so does this.
  proto.addEventListener = function (
    this: EventTarget | undefined,
    type: string,
    fn: EventListenerOrEventListenerObject | null,
    o?: Opts,
  ) {
    const target = this ?? window;
    if (fn && !(target instanceof Element) && !(typeof o === 'object' && (o.once || o.signal))) {
      let byFn = regs.get(target);
      if (!byFn) regs.set(target, (byFn = new WeakMap()));
      let keys = byFn.get(fn);
      if (!keys) byFn.set(fn, (keys = new Set()));
      const k = keyOf(type, o);
      if (!keys.has(k)) {
        keys.add(k);
        hw.listeners++;
      }
    }
    add.call(target, type, fn, o);
  };
  proto.removeEventListener = function (
    this: EventTarget | undefined,
    type: string,
    fn: EventListenerOrEventListenerObject | null,
    o?: Opts,
  ) {
    const target = this ?? window;
    if (fn && regs.get(target)?.get(fn)?.delete(keyOf(type, o))) hw.listeners--;
    remove.call(target, type, fn, o);
  };

  const raf = requestAnimationFrame.bind(window);
  const caf = cancelAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => {
    const id = raf((t) => {
      pending.delete(id);
      cb(t);
    });
    pending.add(id);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    pending.delete(id);
    caf(id);
  };
}

/** Puts `game` (and its camera, view and overlay) on the hook while it is the current game. Returns a function that takes it off. */
export function exposeGame(game: Game, camera?: Camera, view?: View, perf?: PerfOverlay | null): () => void {
  const hw = HOOK && window.__hw; // HOOK first, or the minifier keeps the read in production builds
  if (!hw) return () => {};
  hw.game = game;
  if (camera) hw.camera = camera;
  if (view) hw.view = view;
  if (perf) hw.perf = perf;
  hw.queue = (cmd) => game.queue(cmd);
  hw.stepTicks = (n) => game.stepTicks(n);
  hw.world = () => game.world;
  hw.hash = () => hashWorld(game.world);
  return () => {
    if (hw.game !== game) return;
    delete hw.game;
    delete hw.camera;
    delete hw.view;
    delete hw.perf;
    delete hw.queue;
    delete hw.stepTicks;
    delete hw.world;
    delete hw.hash;
  };
}
