// The frame driver (CORE-005, tech spec §4). The simulation ticks at a fixed TICK_HZ; frames come at whatever
// rate the display runs, and the controller turns frame time into whole ticks.
import { TICK_HZ } from '@/content/balance';

export const TICK_MS = 1000 / TICK_HZ;
/** The longest frame counted, so a tab switch or a debugger pause doesn't fast-forward the game. */
export const MAX_FRAME_MS = 250;
/** Spiral-of-death guard: 4× at 60 fps needs 2 ticks a frame; a slow device may need more, but never this many. */
export const MAX_TICKS_PER_FRAME = 16;
/** How early a frame may come under a frame-rate limit, ms: display frames don't land exactly on it. */
const LIMIT_SLACK_MS = 4;

/** Where frames come from. The browser's is requestAnimationFrame; tests drive a fake one. */
export interface Clock {
  request(cb: (now: number) => void): number;
  cancel(handle: number): void;
}

export const rafClock: Clock = {
  request: (cb) => requestAnimationFrame(cb),
  cancel: (handle) => cancelAnimationFrame(handle),
};

/**
 * Calls `frame(ms)` once per frame with the time since the previous one, clamped to MAX_FRAME_MS. The first frame,
 * and the first after `resync()`, gets 0. Display frames sooner than `minMs()` after the last one are skipped
 * (Battery's 30 fps, PERF-005).
 */
export function startLoop(
  clock: Clock,
  frame: (ms: number) => void,
  minMs: () => number = () => 0,
): { stop(): void; resync(): void } {
  let last: number | undefined;
  const run = (now: number) => {
    handle = clock.request(run); // before frame(), so a stop() from inside it cancels the next frame
    if (last !== undefined && now - last < minMs() - LIMIT_SLACK_MS) return;
    const ms = last === undefined ? 0 : Math.min(now - last, MAX_FRAME_MS);
    last = now;
    frame(ms);
  };
  let handle = clock.request(run);
  return {
    stop: () => clock.cancel(handle),
    resync: () => (last = undefined),
  };
}
