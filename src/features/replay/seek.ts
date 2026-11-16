// Keyframes and seeking (REPLAY-003, tech spec §12). As a pass first reaches each 30 s of game time, the seeker
// keeps a copy of the world, and the timeline's markers (REPLAY-005). seek(t) copies the nearest keyframe at or before t and simulates on to t: no rendering
// and no sound, because nothing is drawn or played from it. Past the last keyframe it simulates on from that one and
// keeps the keyframes it passes. The renderer snaps its eased values when it's handed a new world, and Pulse starts
// again on a jump in time, so neither needs telling.
import { secondsToTicks } from '@/sim/clock';
import type { Command, SimEvent, World } from '@/sim/types';
import { createWorld } from '@/sim/world';
import { cityOf, type ReplayFile } from './format';
import { MarkerLog } from './markers';
import { firstAt, playFrom } from './runner';

export const KEYFRAME_TICKS = secondsToTicks(30);
/** About 8 MB of keyframes, counted as their JSON length. */
export const MAX_KEYFRAME_BYTES = 8_000_000;

export class Seeker {
  /** Keyframe k is the world at tick k × every, before that tick's commands went in. */
  private frames: World[] = [];
  private sizes: number[] = [];
  private every = KEYFRAME_TICKS;
  /** The tick the replay ends at. */
  readonly end: number;
  /** The timeline's markers, gathered by the same passes that keep the keyframes (REPLAY-005). */
  readonly marks: MarkerLog;

  constructor(
    readonly file: ReplayFile,
    private readonly cap = MAX_KEYFRAME_BYTES,
  ) {
    this.end = file.summary.ticks;
    this.marks = new MarkerLog(file);
    this.keep(createWorld(file.seed, cityOf(file), file.rules));
  }

  /**
   * Hand it the world at each tick a pass reaches, before that tick's commands, with the events of the step that got
   * there (runReplay's `onTick`). Keyframes and markers then always cover the same ticks.
   */
  readonly capture = (w: Readonly<World>, events: readonly SimEvent[] = []): void => {
    if (w.tick === this.frames.length * this.every) this.keep(structuredClone(w) as World);
    this.marks.onTick(w, events);
  };

  /**
   * The game controller's `script` in replay mode (REPLAY-004): each tick's logged commands, or null at the end.
   * Keyframes come from seeks: the viewer's background pass is the first pass (D-120).
   */
  readonly script = (w: Readonly<World>): readonly Command[] | null => {
    if (w.tick >= this.end) return null;
    const out: Command[] = [];
    const { log } = this.file;
    for (let i = firstAt(log, w.tick); log[i]?.tick === w.tick; i++) out.push(log[i]!.cmd);
    return out;
  };

  /** A new world at tick `t` (kept within the replay), the caller's to step on. */
  seek(t: number): World {
    const at = Math.max(0, Math.min(Math.floor(t), this.end));
    const k = Math.min(Math.floor(at / this.every), this.frames.length - 1);
    return playFrom(structuredClone(this.frames[k]!), this.file, { until: at, onTick: this.capture });
  }

  /** Keyframes kept and their spacing in ticks, for tests. */
  get stats() {
    return { count: this.frames.length, every: this.every, bytes: this.sizes.reduce((a, b) => a + b, 0) };
  }

  private keep(w: World) {
    this.frames.push(w);
    // ponytail: JSON length as the size, not the heap's; measure with performance.measureUserAgentSpecificMemory if it matters
    this.sizes.push(JSON.stringify(w).length);
    // Over the cap: every other keyframe goes and the spacing doubles, so frame k stays at tick k × every.
    while (this.stats.bytes > this.cap && this.frames.length > 1) {
      this.frames = this.frames.filter((_, i) => i % 2 === 0);
      this.sizes = this.sizes.filter((_, i) => i % 2 === 0);
      this.every *= 2;
    }
  }
}
