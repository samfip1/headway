// The leaderboard server (DAILY-004): only replays that play out as claimed, of that challenge, on this build, are
// counted; each handle keeps its best; an address is held to its rate. `npm run test:load` posts 1 000 runs.
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';
import { CITIES } from '@/content/cities';
import { challengeFor } from '@/features/daily/generate';
import { newHandle } from '@/features/daily/handles';
import { encodeReplay, replayOf, type ReplayFile } from '@/features/replay/format';
import { playUntil } from '@/sim/bot';
import { TICKS_PER_WEEK } from '@/sim/clock';
import { int, seedStreams } from '@/sim/rng';
import { applyCommand } from '@/sim/commands';
import { runEnded } from '@/sim/progression';
import { step } from '@/sim/step';
import type { Command, SimEvent, World } from '@/sim/types';
import { createWorld } from '@/sim/world';
import type { Row } from '@/features/daily/leaderboard';
import { createLeaderboard, RATE } from './leaderboard';

const NOW = Date.parse('2026-12-09T12:00:00Z');
const TODAY = { kind: 'daily', key: '2026-12-09' } as const;
const c = challengeFor('daily', new Date(NOW));

const CITY = CITIES[c.cityId]!;
const replay = (world: World, log: { tick: number; cmd: Command }[]) =>
  JSON.parse(encodeReplay(replayOf({ world, log })!)) as ReplayFile;

/** The bot's run at today's daily, to its end. */
function run(): ReplayFile {
  const w = createWorld(c.seed, CITY, c.rules);
  const log: { tick: number; cmd: Command }[] = [];
  playUntil(w, 60 * TICKS_PER_WEEK, log);
  return replay(w, log);
}
/** A worse run: one line through the first three stations, and nothing more. */
function lazyRun(): ReplayFile {
  const w = createWorld(c.seed, CITY, c.rules);
  const log: { tick: number; cmd: Command }[] = [];
  const ev: SimEvent[] = [];
  const send = (cmd: Command) => {
    log.push({ tick: w.tick, cmd });
    applyCommand(w, cmd, ev);
  };
  while (w.stations.length < 3) step(w, [], ev);
  send({ t: 'line.create', stops: w.stations.slice(0, 3).map((x) => x.id) });
  while (!runEnded(w)) {
    if (w.status === 'awaitingUpgrade') send({ t: 'upgrade.choose', pick: 0 });
    step(w, [], ev);
  }
  return replay(w, log);
}

const server = () => {
  let t = NOW;
  const s = createLeaderboard(new DatabaseSync(':memory:'), () => t);
  return { ...s, later: (ms: number) => (t += ms) };
};
const post = (s: ReturnType<typeof server>, body: unknown, ip = '1.2.3.4') =>
  s.fetch(new Request('http://x/scores', { method: 'POST', body: JSON.stringify(body) }), ip);
const board = async (s: ReturnType<typeof server>) =>
  (await (await s.fetch(new Request(`http://x/scores?kind=daily&key=${TODAY.key}`), '')).json()) as {
    rows: Row[];
    total: number;
  };
const R = run();
const ok = { challenge: TODAY, handle: 'Amber Ferry 27', replayFile: R };

test('a run that plays out as claimed is counted, from what the server played', async () => {
  const s = server();
  const res = await post(s, ok);
  expect(res.status).toBe(201);
  expect(await res.json()).toEqual({ delivered: R.summary.score, rank: 1, total: 1 });
  expect((await board(s)).rows).toEqual([
    expect.objectContaining({ rank: 1, handle: 'Amber Ferry 27', delivered: R.summary.score }),
  ]);
});

test('tampered, foreign and malformed posts are refused, and none shows on the board', async () => {
  const s = server();
  const edit = (f: (r: ReplayFile) => void) => {
    const r = structuredClone(R);
    f(r);
    return { ...ok, replayFile: r };
  };
  const status = async (body: unknown) => (await post(s, body)).status;
  expect(await status(edit((r) => (r.summary.score += 100)))).toBe(422); // a better score than was played
  expect(await status(edit((r) => (r.finalHash = '0123456789abcdef')))).toBe(422);
  expect(await status(edit((r) => void (r.log as unknown[]).pop()))).toBe(422); // a command left out
  expect(await status(edit((r) => (r.seed += 1)))).toBe(422); // another game
  expect(await status(edit((r) => (r.rules = { ...r.rules, lineCap: 7 })))).toBe(422); // easier rules
  expect(await status(edit((r) => (r.summary.ticks = 1e9)))).toBe(422); // would tie the server up
  expect(await status(edit((r) => (r.appVersion = '0.0.0-old')))).toBe(409);
  expect(await status({ ...ok, challenge: { kind: 'daily', key: '2026-12-08' } })).toBe(422); // yesterday's
  expect(await status({ ...ok, challenge: { kind: 'daily', key: '2026-12-11' } })).toBe(400); // not started
  expect(await status({ ...ok, handle: 'Robert Smith' })).toBe(400); // only made-up handles
  expect(await status({ ...ok, replayFile: { v: 1 } })).toBe(400);
  expect((await s.fetch(new Request('http://x/scores', { method: 'POST', body: '{"v":' }), '')).status).toBe(
    400,
  );
  expect(await board(s)).toEqual({ rows: [], total: 0 });
});

test('each handle keeps its best run; ties share a rank', async () => {
  const s = server();
  const worse = lazyRun();
  expect(worse.summary.score).toBeLessThan(R.summary.score);
  await post(s, ok);
  expect(await (await post(s, { ...ok, replayFile: worse })).json()).toMatchObject({ rank: 2, total: 1 });
  await post(s, { ...ok, handle: 'Teal Tram 40' });
  await post(s, { ...ok, handle: 'Jade Depot 11', replayFile: worse });
  expect((await board(s)).rows.map((r) => [r.rank, r.handle])).toEqual([
    [1, 'Amber Ferry 27'],
    [1, 'Teal Tram 40'],
    [3, 'Jade Depot 11'],
  ]);
});

test(`an address gets ${RATE.posts} posts in ${RATE.windowMs / 60_000} minutes`, async () => {
  const s = server();
  const bad = { ...ok, replayFile: null }; // refused cheaply, but still counted
  for (let i = 0; i < RATE.posts; i++) expect((await post(s, bad)).status).toBe(400);
  expect((await post(s, bad)).status).toBe(429);
  expect((await post(s, bad, '5.6.7.8')).status).toBe(400); // another address
  s.later(RATE.windowMs);
  expect((await post(s, bad)).status).toBe(400);
});

const LOAD = process.env.LOAD ? 1000 : 30;
test(`${LOAD} posts from different players are all checked and counted`, async () => {
  const s = server();
  const rng = seedStreams(7).map;
  const handles = new Set<string>();
  while (handles.size < LOAD) handles.add(newHandle(() => int(rng, 0, 9999) / 10_000));
  const t0 = performance.now();
  let i = 0;
  for (const handle of handles) {
    const res = await post(s, { ...ok, handle }, `10.0.${i >> 8}.${i++ & 255}`);
    expect(res.status).toBe(201);
  }
  const ms = performance.now() - t0;
  if (process.env.LOAD)
    console.log(`${LOAD} posts in ${Math.round(ms)} ms: ${(ms / LOAD).toFixed(1)} ms each`);
  const b = await board(s);
  expect(b.total).toBe(LOAD);
  expect(b.rows).toHaveLength(20);
}, 600_000);
