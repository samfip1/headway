// The audio engine (SOUND-001, tech spec §14): one AudioContext, made at the first user gesture, with master →
// (music, effects) buses whose volumes follow the settings. Before that gesture every sound is dropped, and
// without Web Audio the game simply stays silent. Effects go through a ducker that dips them while the weekly pick is
// open and under the game-over pad; those moments' own sounds (LEADS) go round it (SOUND-002). A run's city bed plays
// on the music bus (SOUND-003).
import { get, subscribe } from '@/persist/settings';
import { runEnded } from '@/sim/progression';
import type { AmbientSpec, Id, SimEvent, World } from '@/sim/types';
import { type Bed, mood, startBed } from './ambient';
import { createBoard, LEADS, type Sound, VOICES } from './sounds';

/** How far the other effects dip under a moment, and for how long under the game-over pad (its length), s. */
const DUCK = 0.3;
const OVER_S = 1.6;

let ctx: AudioContext | undefined;
let master: GainNode;
let music: GainNode;
let effects: GainNode;
let ducker: GainNode;
let quiet = 0; // depth of suspendDuring
let ducked = false;
let release: ReturnType<typeof setTimeout> | undefined;

function duck(on: boolean) {
  if (!ctx || on === ducked) return;
  ducked = on;
  ducker.gain.setTargetAtTime(on ? DUCK : 1, ctx.currentTime, 0.08);
}

/** Volumes glide over ~20 ms, so a dragged slider doesn't crackle. */
function follow() {
  const s = get();
  const t = ctx!.currentTime;
  master.gain.setTargetAtTime(s.mute ? 0 : s.master, t, 0.02);
  music.gain.setTargetAtTime(s.music, t, 0.02);
  effects.gain.setTargetAtTime(s.effects, t, 0.02);
}

function unlock() {
  // Only a gesture that grants activation may start audio (a touch's pointerup, not its pointerdown)
  if (navigator.userActivation && !navigator.userActivation.isActive) return;
  if (!ctx) {
    if (typeof AudioContext !== 'function') return;
    ctx = new AudioContext();
    master = new GainNode(ctx, { gain: 0 });
    master.connect(ctx.destination);
    music = new GainNode(ctx);
    music.connect(master);
    effects = new GainNode(ctx);
    effects.connect(master);
    ducker = new GainNode(ctx);
    ducker.connect(effects);
    follow();
    subscribe(follow);
    tend(); // a run that began before the first gesture
  }
  // Also wakes a context the OS suspended later, such as iOS after a call. A resume still pending when the page goes
  // away is rejected; that only means silence.
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
}

/** What a hover or a toggle clicks: an enabled button, or the label of an enabled switch, radio or checkbox. */
const CONTROL = 'button:not(:disabled), label:has(input:not(:disabled))';
let hovered: Element | null = null;

/**
 * Called once at startup: the first gesture makes the context, and each later one keeps it awake. A mouse moving onto
 * a control makes the hover click, once per control (SOUND-002); a switch, radio or checkbox changing makes the press
 * that Button makes on click.
 */
export function installAudio() {
  for (const type of ['pointerdown', 'pointerup', 'keydown']) addEventListener(type, unlock, true);
  // pointermove, not pointerover: a control appearing under a still pointer isn't a hover
  addEventListener('pointermove', (e) => {
    const c = e.pointerType === 'mouse' && e.target instanceof Element ? e.target.closest(CONTROL) : null;
    if (c !== hovered && (hovered = c)) play('hover');
  });
  addEventListener(
    'change',
    (e) => e.target instanceof HTMLInputElement && /^(radio|checkbox)$/.test(e.target.type) && play('press'),
    true,
  );
}

const board = createBoard(
  () => performance.now(),
  (s, arg) => {
    if (ctx && !quiet && !get().mute) VOICES[s](ctx, LEADS.includes(s) ? effects : ducker, arg);
  },
);

/** Plays `s` from the UI; `arg` is what its voice takes, such as the swell's pitch. */
export const play = (s: Sound, arg?: number) => void board.play(s, arg);
/**
 * A frame's events from the game (its `onEvents`), with where a station is across the screen for the arrivals (-1 to
 * 1, null off screen). The effects duck while the weekly pick is up, and for the length of the game-over pad.
 */
export function consume(
  events: readonly SimEvent[],
  world: Readonly<World>,
  pan?: (station: Id) => number | null,
) {
  board.consume(events, world, pan);
  if (events.some((e) => e.e === 'gameOver')) {
    tend(); // the bed drops under the pad now, not at the next poll
    clearTimeout(release);
    duck(true);
    release = setTimeout(() => duck(false), OVER_S * 1000);
  } else if (!runEnded(world)) duck(world.status === 'awaitingUpgrade');
}

/** Runs `fn` with every sound dropped: for fast seeks and replays that ask for quiet. */
export function suspendDuring<T>(fn: () => T): T {
  quiet++;
  try {
    return fn();
  } finally {
    quiet--;
  }
}

/** How often the bed checks on its run, ms. Its changes glide over seconds, so this is plenty. */
const TEND_MS = 1000;
let bed: { spec: AmbientSpec | undefined; world: () => Readonly<World>; live?: Bed } | null = null;

/** Starts the bed once there is a context, and keeps it in step with its run. Silent while the page is hidden. */
function tend() {
  if (!ctx || !bed) return;
  bed.live ??= startBed(ctx, music, bed.spec);
  const m = mood(bed.world(), bed.spec);
  bed.live.set(document.hidden ? { ...m, level: 0 } : m);
}

/** Plays a city's sound bed for the run `world` gives, until the returned function fades it out (SOUND-003). */
export function ambience(spec: AmbientSpec | undefined, world: () => Readonly<World>): () => void {
  const mine: NonNullable<typeof bed> = { spec, world };
  bed = mine;
  tend();
  const poll = setInterval(tend, TEND_MS);
  document.addEventListener('visibilitychange', tend);
  return () => {
    clearInterval(poll);
    document.removeEventListener('visibilitychange', tend);
    mine.live?.stop();
    if (bed === mine) bed = null;
  };
}
