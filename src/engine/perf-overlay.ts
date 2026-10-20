// The developer performance overlay (PERF-001, tech spec §15): FPS (1 s average and the worst frame), frame ms, sim
// ms and ticks per frame, render ms, React commits per second, and what the world holds. The game controller
// times each frame with performance.now() and hands the figures in; the overlay adds them up in four 250 ms
// buckets, so the last second is always on show, and rewrites its text 4 times a second. No React, and no
// allocation per frame.
import type { World } from '@/sim/types';

const BUCKET_MS = 250;
const BUCKETS = 4; // 4 × 250 ms: one second

interface Bucket {
  span: number; // ms of frames
  n: number;
  worst: number;
  sim: number;
  ticks: number;
  render: number;
  commits: number;
}
const empty = (b: Bucket) => {
  b.span = b.n = b.worst = b.sim = b.ticks = b.render = b.commits = 0;
};

export interface PerfOverlay {
  /** Once per frame: its length, the time spent ticking and how many ticks, and the time spent drawing (ms). */
  frame(ms: number, simMs: number, ticks: number, renderMs: number): void;
  /** A React commit, from a <Profiler>. */
  commit(): void;
  /** While false nothing is written (the figures still add up). */
  shown: boolean;
}

/**
 * Writes the report into `out` 4 times a second. `commits` is false where the <Profiler> never reports, as in
 * a production build.
 */
export function createPerfOverlay(
  out: { textContent: string | null },
  world: () => Readonly<World> | null,
  { commits = true } = {},
): PerfOverlay {
  const buckets: Bucket[] = Array.from({ length: BUCKETS }, () => {
    const b = {} as Bucket;
    empty(b);
    return b;
  });
  let cur = 0;

  const report = () => {
    let span = 0;
    let n = 0;
    let worst = 0;
    let sim = 0;
    let ticks = 0;
    let render = 0;
    let commitCount = 0;
    for (const b of buckets) {
      span += b.span;
      n += b.n;
      worst = Math.max(worst, b.worst);
      sim += b.sim;
      ticks += b.ticks;
      render += b.render;
      commitCount += b.commits;
    }
    const per = (x: number) => (n ? x / n : 0);
    const w = world();
    let riders = 0;
    for (const s of w?.stations ?? []) riders += s.waiting.length;
    for (const t of w?.trains ?? []) riders += t.riders.length;
    return [
      `fps\t${span ? Math.round((n * 1000) / span) : 0}, worst frame ${worst.toFixed(1)} ms`,
      `frame\t${per(span).toFixed(1)} ms`,
      `sim\t${per(sim).toFixed(2)} ms, ${per(ticks).toFixed(1)} ticks`,
      `render\t${per(render).toFixed(2)} ms`,
      `react\t${commits ? `${Math.round((commitCount * 1000) / Math.max(span, 1))} commits/s` : 'dev builds only'}`,
      `world\t${w?.stations.length ?? 0} stations, ${w?.trains.length ?? 0} trains, ${riders} passengers`,
    ].join('\n');
  };

  return {
    shown: true,
    frame(ms, simMs, ticks, renderMs) {
      const b = buckets[cur]!;
      b.span += ms;
      b.n++;
      if (ms > b.worst) b.worst = ms;
      b.sim += simMs;
      b.ticks += ticks;
      b.render += renderMs;
      if (b.span < BUCKET_MS) return;
      if (this.shown) out.textContent = report();
      cur = (cur + 1) % BUCKETS;
      empty(buckets[cur]!);
    },
    commit() {
      buckets[cur]!.commits++;
    },
  };
}
