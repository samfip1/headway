// TEST-003: the balance harness. Plays the greedy bot (scripts/bot.ts) on seeds 1..n and reports how long it
// survives and what it scores. Same arguments, same report.
// Usage: node scripts/simulate.ts [--city verrow] [--seeds 200] [--tides] [--json]
//        node scripts/simulate.ts --demo   re-records the menu's attract demo after a balance change (D-90)
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { parseArgs } from 'node:util';

// src/ is written for Vite: `@/` paths and imports without an extension. Teach Node both before loading any of it.
const SRC = new URL('../src/', import.meta.url);
registerHooks({
  resolve(spec, ctx, next) {
    const url = spec.startsWith('@/') ? new URL(spec.slice(2), SRC) : null;
    if ((url || spec.startsWith('.')) && !/\.\w+$/.test(spec)) {
      const base = url ?? new URL(spec, ctx.parentURL);
      for (const ext of ['.ts', '/index.ts']) {
        const file = new URL(base.href + ext);
        if (existsSync(file)) return next(file.href, ctx);
      }
    }
    return next(url?.href ?? spec, ctx);
  },
});

const { MAX_WEEKS, play, recordDemo, summarize } = await import('./bot.ts');

const { values: args } = parseArgs({
  options: {
    city: { type: 'string', default: 'verrow' },
    seeds: { type: 'string', default: '200' },
    tides: { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
    demo: { type: 'boolean', default: false },
  },
});

if (args.demo) {
  // The first of 12 seeds a city, Verrow first, that the bot plays cleanly to the demo's end.
  const tried = ['verrow', 'port-calla'].flatMap((city) =>
    Array.from({ length: 12 }, (_, i) => recordDemo(i + 1, city)),
  );
  for (const r of tried)
    console.log(
      `${r.city} seed ${r.seed}: ${r.lines} lines, ${r.rejected} refused, ${r.connected ? 'all' : 'not all'} stations on a line, ${r.crowdSeconds.toFixed(0)} s over capacity`,
    );
  const best = tried.find((r) => !r.rejected && r.lines >= 3 && r.connected && r.crowdSeconds === 0);
  if (!best) throw new Error('No seed gives a clean demo');
  console.log(`\n${best.city}, seed ${best.seed}. The commands for src/content/demo.ts:\n`);
  for (const c of best.commands) console.log(`    { tick: ${c.tick}, cmd: ${JSON.stringify(c.cmd)} },`);
  process.exit(0);
}
const seeds = Number(args.seeds);
if (!Number.isInteger(seeds) || seeds < 1)
  throw new Error(`--seeds must be a whole number above 0, not "${args.seeds}"`);

const started = performance.now();
// ponytail: one thread. A full 30-week game takes about 0.5 s, so 200 of them would miss the 60 s budget; if tuned
// runs get that long, split the seeds over worker_threads (each worker must register the hook above).
const runs = Array.from({ length: seeds }, (_, i) => play(i + 1, args.city, args.tides));
const report = summarize(args.city, args.tides, runs);
const seconds = (performance.now() - started) / 1000;

if (args.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const row = (name: string, d: { p10: number; p50: number; p90: number }) =>
    `${name.padEnd(8)}${[d.p10, d.p50, d.p90].map((x) => String(x).padStart(9)).join('')}`;
  const top = Math.max(...report.histogram);
  const first = report.histogram.findIndex((n) => n > 0);
  const last = report.histogram.findLastIndex((n) => n > 0);
  console.log(
    [
      `${args.city}, ${seeds} seeds, tides ${args.tides ? 'on' : 'off'} (${seconds.toFixed(1)} s)`,
      '',
      `${''.padEnd(8)}${['p10', 'p50', 'p90'].map((h) => h.padStart(9)).join('')}`,
      row('weeks', report.weeks),
      row('score', report.score),
      row('peaks', report.peakSd),
      '',
      `Reached week ${MAX_WEEKS}: ${report.survived} of ${seeds}`,
      `Commands refused: ${(report.rejected * 100).toFixed(1)} %`,
      "Peaks: how far each day's worst crowding timer (0 to 1) strays from the run's average",
      '',
      'Weeks survived',
      ...report.histogram
        .slice(first, last + 1)
        .map(
          (n, i) =>
            `${String(first + i).padStart(4)} ${'█'.repeat(Math.round((n / top) * 40))}${n ? ` ${n}` : ''}`,
        ),
    ].join('\n'),
  );
}
