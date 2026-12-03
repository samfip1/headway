// The leaderboard server (DAILY-004, docs/backend-contract.md): one fetch handler over SQLite. A score is never taken
// from the client: it posts a replay, and the server plays it again with the game's own src/sim, checks it ends on
// its hash and is a game of that challenge, and stores what the replay's world delivered. A handle is the only thing
// stored about a player, and it is made of fixed words (handles.ts). Addresses are counted in memory for the rate
// limit and never written down.
import type { DatabaseSync } from 'node:sqlite';
import { type ChallengeKind, challengeFor } from '@/features/daily/generate';
import { isHandle } from '@/features/daily/handles';
import type { Row } from '@/features/daily/leaderboard';
import { dateOf } from '@/features/daily/seed';
import { decodeReplay, MAX_BYTES } from '@/features/replay/format';
import { runReplay } from '@/features/replay/runner';
import { TICKS_PER_WEEK } from '@/sim/clock';
import { hashWorld } from '@/sim/hash';
import { evaluate } from '@/sim/objectives';

declare const __APP_VERSION__: string; // package.json's version, set by vite.config.ts

/** A post is a replay (under 2 MB) and a few fields. */
export const MAX_BODY = MAX_BYTES + 1024;
/** How many rows a board shows. */
export const TOP = 20;
/** Posts each address may make in a window. */
export const RATE = { posts: 20, windowMs: 10 * 60_000 };
/** No challenge lasts this long: a longer replay is refused before it is played (it would tie the server up). */
const MAX_TICKS = 200 * TICKS_PER_WEEK;
const DAY_MS = 86_400_000;

const HEADERS = {
  'content-type': 'application/json',
  // No cookies or credentials, so any page may read the boards
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'content-type',
};
const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: HEADERS });
const refuse = (status: number, ...errors: string[]) => json(status, { errors });
const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const same = (a: object, b: object) => {
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
  return [...keys].every((k) => JSON.stringify(x[k]) === JSON.stringify(y[k]));
};

/** The challenge a kind and key name, if it is one that has started. */
function challengeAt(kind: unknown, key: unknown, now: number) {
  if ((kind !== 'daily' && kind !== 'weekly') || typeof key !== 'string') return null;
  const at = dateOf(kind as ChallengeKind, key);
  return at && at.getTime() <= now + DAY_MS ? { kind: kind as ChallengeKind, key, at } : null;
}

export function createLeaderboard(db: DatabaseSync, now: () => number = Date.now) {
  // One row per handle and challenge: its best run. Ranked as the Daily screen ranks a player's own runs: a win, then
  // how far towards the goal, then deliveries.
  db.exec(`CREATE TABLE IF NOT EXISTS scores (
    key TEXT NOT NULL, handle TEXT NOT NULL, won INTEGER NOT NULL, progress REAL NOT NULL,
    delivered INTEGER NOT NULL, label TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (key, handle))`);
  const keep = db.prepare(`INSERT INTO scores VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (key, handle) DO UPDATE
    SET won = excluded.won, progress = excluded.progress, delivered = excluded.delivered, label = excluded.label,
    at = excluded.at WHERE (excluded.won, excluded.progress, excluded.delivered) > (won, progress, delivered)`);
  const ahead = db.prepare(
    'SELECT COUNT(*) AS n FROM scores WHERE key = ? AND (won, progress, delivered) > (?, ?, ?)',
  );
  const count = db.prepare('SELECT COUNT(*) AS n FROM scores WHERE key = ?');
  const top = db.prepare(`SELECT handle, won, progress, delivered, label FROM scores WHERE key = ?
    ORDER BY won DESC, progress DESC, delivered DESC, at ASC LIMIT ${TOP}`);
  const posts = new Map<string, number[]>(); // address → times of its posts in the window

  /** False when the address has used up its posts; counts this one otherwise. */
  function allowed(ip: string): boolean {
    const t = now();
    for (const [k, ts] of posts) {
      const live = ts.filter((x) => t - x < RATE.windowMs);
      if (live.length) posts.set(k, live);
      else posts.delete(k);
    }
    const mine = posts.get(ip) ?? [];
    if (mine.length >= RATE.posts) return false;
    posts.set(ip, [...mine, t]);
    return true;
  }

  function board(url: URL): Response {
    const c = challengeAt(url.searchParams.get('kind'), url.searchParams.get('key'), now());
    if (!c) return refuse(400, 'no such challenge');
    let rank = 0;
    let last: unknown[] = [];
    const rows = (
      top.all(c.key) as unknown as (Omit<Row, 'won' | 'rank'> & { won: number; progress: number })[]
    ).map((r, i) => {
      const key = [r.won, r.progress, r.delivered];
      if (key.some((x, j) => x !== last[j])) rank = i + 1; // a tie shares its rank
      last = key;
      return { rank, handle: r.handle, won: r.won === 1, delivered: r.delivered, label: r.label };
    });
    return json(200, { rows, total: (count.get(c.key) as { n: number }).n });
  }

  async function post(req: Request, ip: string): Promise<Response> {
    if (!allowed(ip)) return refuse(429, 'too many posts: try again in a few minutes');
    const text = await req.text();
    if (text.length > MAX_BODY) return refuse(400, 'too large to be a replay');
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return refuse(400, 'not JSON');
    }
    if (!isObj(body) || !isObj(body.challenge)) return refuse(400, 'challenge: missing');
    const c = challengeAt(body.challenge.kind, body.challenge.key, now());
    if (!c) return refuse(400, 'challenge: no such challenge');
    if (!isHandle(body.handle)) return refuse(400, 'handle: not one the game makes');
    const d = decodeReplay(JSON.stringify(body.replayFile ?? null));
    if (!d.ok) return refuse(400, ...d.errors);
    const r = d.replay;
    if (r.appVersion !== __APP_VERSION__) return refuse(409, `build ${r.appVersion} isn't accepted`);
    const want = challengeFor(c.kind, c.at);
    if (r.seed !== want.seed || r.cityId !== want.cityId || !same(r.rules, want.rules))
      return refuse(422, 'not a game of this challenge');
    if (r.summary.ticks > MAX_TICKS) return refuse(422, 'longer than any challenge');
    let w;
    try {
      w = runReplay(r);
    } catch {
      return refuse(422, "the run doesn't play out as claimed");
    }
    if (hashWorld(w) !== r.finalHash || JSON.stringify(w.over) !== JSON.stringify(r.summary))
      return refuse(422, "the run doesn't play out as claimed");
    const o = evaluate(w)!; // every challenge has an objective
    const won = w.status === 'won' ? 1 : 0;
    const delivered = w.stats.delivered;
    keep.run(c.key, body.handle, won, o.progress, delivered, o.label, now());
    const rank = (ahead.get(c.key, won, o.progress, delivered) as { n: number }).n + 1;
    return json(201, { delivered, rank, total: (count.get(c.key) as { n: number }).n });
  }

  return {
    /** Answers one request. `ip` is the client's address, for the rate limit only. */
    async fetch(req: Request, ip: string): Promise<Response> {
      const url = new URL(req.url);
      if (req.method === 'OPTIONS') return json(204);
      if (url.pathname === '/health') return json(200, { ok: true });
      if (url.pathname !== '/scores') return refuse(404, 'not found');
      if (req.method === 'GET') return board(url);
      if (req.method === 'POST') return post(req, ip);
      return refuse(405, 'GET or POST');
    },
  };
}
