// Render quality (PERF-005, tech spec §15): what drawing may cost, by the player's choice in Settings. High and
// Battery are fixed. Auto watches the frames: when they run slow it steps down (the backing-store cap from 2 to 1.5 to
// 1, then the line glow, then the heat layer), and when they have room again it steps back up. Phones start Auto at
// a cap of 1.5.
import type { Settings } from '@/persist/settings';

export interface Quality {
  /** The highest backing-store scale (device pixels per CSS pixel). */
  cap: number;
  glow: boolean;
  heat: boolean;
  /** The least time between frames, ms; 0 runs at the display's rate. */
  minFrameMs: number;
}

/** Auto's steps, best first. */
export const STEPS: readonly Quality[] = [
  { cap: 2, glow: true, heat: true, minFrameMs: 0 },
  { cap: 1.5, glow: true, heat: true, minFrameMs: 0 },
  { cap: 1, glow: true, heat: true, minFrameMs: 0 },
  { cap: 1, glow: false, heat: true, minFrameMs: 0 },
  { cap: 1, glow: false, heat: false, minFrameMs: 0 },
];
const FIXED = {
  high: { cap: 3, glow: true, heat: true, minFrameMs: 0 },
  battery: { cap: 1, glow: false, heat: true, minFrameMs: 1000 / 30 },
} as const satisfies Record<string, Quality>;

/** A touch-first device, which gets a phone's cap of 1.5 to start. Tablets count: their fill rate is a phone's. */
const PHONE = globalThis.matchMedia?.('(pointer: coarse)').matches ?? false;
/** The step Auto starts at. */
export const AUTO_START = PHONE ? 1 : 0;

/** A choice's quality, with Auto at `step`. */
export const qualityFor = (choice: Settings['quality'], step = AUTO_START): Quality =>
  choice === 'auto' ? STEPS[step]! : FIXED[choice];

/** Frames are judged in windows this long, ms. */
export const WINDOW_MS = 2000;
/** A window whose frames average more than this, of work or from one to the next, steps down, ms. */
export const SLOW_MS = 20;
/** Windows whose frames average less work than this for UP_AFTER_MS step back up, ms. */
export const FAST_MS = 12;
export const UP_AFTER_MS = 10_000;

/**
 * Auto's step, from frame times. A step up that the very next window undoes is never tried again, so it can't
 * see-saw between two steps. `onStep` hears each change.
 */
export function createAuto(start: number, onStep: (step: number) => void) {
  let step = start;
  let ceiling = 0; // the best step still worth trying
  let tried = false; // the last window stepped up
  let span = 0; // ms of frames in this window
  let work = 0;
  let n = 0;
  let calm = 0; // ms of fast windows in a row
  const move = (to: number) => {
    step = to;
    calm = 0;
    onStep(step);
  };
  return {
    /** One frame: ms since the one before, and ms spent on it. */
    frame(ms: number, spent: number) {
      if (ms <= 0) return; // the first frame, or the first back from a hidden tab
      span += ms;
      work += spent;
      n++;
      if (span < WINDOW_MS) return;
      const slow = Math.max(span, work) / n > SLOW_MS;
      const fast = !slow && work / n < FAST_MS;
      span = work = n = 0;
      if (slow) {
        if (tried) ceiling = step + 1;
        tried = false;
        if (step < STEPS.length - 1) move(step + 1);
        return;
      }
      tried = false;
      calm = fast ? calm + WINDOW_MS : 0;
      if (calm >= UP_AFTER_MS && step > ceiling) {
        tried = true;
        move(step - 1);
      }
    },
  };
}
