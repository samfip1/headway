// The leaderboard's client (DAILY-004): posts a challenge run's replay when the player asks to, and reads a board.
// There is one only when the build names a server (VITE_LEADERBOARD_URL); without one nothing about it shows. A post
// that can't get through is kept on the device and sent the next time the Daily screen opens.
import type { ReplayFile } from '@/features/replay/format';
import type { RunChallenge } from '@/persist/saves';
import type { ChallengeKind } from './generate';
import { isHandle, newHandle } from './handles';

export const SERVER: string | null = (import.meta.env.VITE_LEADERBOARD_URL as string | undefined) || null;

/** One line of a board, as the server sends it. */
export interface Row {
  rank: number;
  handle: string;
  won: boolean;
  delivered: number;
  /** "212 / 350 delivered by week 10" */
  label: string;
}
export type Posted =
  | { ok: true; rank: number; total: number }
  | { ok: false; later: true } // offline, or the server is busy: kept, and sent again later
  | { ok: false; later: false; error: string };

interface Post {
  challenge: RunChallenge;
  handle: string;
  replayFile: ReplayFile;
}

const HANDLE_KEY = 'hw.handle.v1';
const PENDING_KEY = 'hw.leaderboard.pending.v1';
/** Posts kept for later, newest last: older ones go past this. */
const MAX_PENDING = 10;

const local = (): Storage | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

/** This device's handle, made the first time it's asked for. */
export function myHandle(): string {
  const kept = local()?.getItem(HANDLE_KEY);
  if (isHandle(kept)) return kept;
  const made = newHandle(Math.random);
  try {
    local()?.setItem(HANDLE_KEY, made);
  } catch {
    // storage full or off: a new handle next time
  }
  return made;
}

function pending(): Post[] {
  try {
    const x: unknown = JSON.parse(local()?.getItem(PENDING_KEY) ?? '[]');
    return Array.isArray(x) ? (x as Post[]) : [];
  } catch {
    return [];
  }
}
function keep(posts: Post[]): void {
  try {
    if (posts.length) local()?.setItem(PENDING_KEY, JSON.stringify(posts.slice(-MAX_PENDING)));
    else local()?.removeItem(PENDING_KEY);
  } catch {
    // full: this one is lost, the replay itself is still in the library
  }
}

async function send(p: Post): Promise<Posted> {
  let res: Response;
  try {
    // text/plain keeps it a simple request: no preflight
    res = await fetch(`${SERVER}/scores`, { method: 'POST', body: JSON.stringify(p) });
  } catch {
    return { ok: false, later: true };
  }
  const body = (await res.json().catch(() => ({}))) as { rank?: number; total?: number; errors?: string[] };
  if (res.status === 201) return { ok: true, rank: body.rank ?? 0, total: body.total ?? 0 };
  if (res.status === 429 || res.status >= 500) return { ok: false, later: true };
  return { ok: false, later: false, error: body.errors?.[0] ?? "it wasn't accepted" };
}

/** Posts a finished challenge run under this device's handle. */
export async function post(challenge: RunChallenge, replayFile: ReplayFile): Promise<Posted> {
  const p = { challenge, handle: myHandle(), replayFile };
  const r = await send(p);
  if (!r.ok && r.later) keep([...pending(), p]);
  return r;
}

/** Sends the posts kept for later. Those that still can't get through stay. */
export async function flush(): Promise<void> {
  const left: Post[] = [];
  for (const p of pending()) {
    const r = await send(p);
    if (!r.ok && r.later) left.push(p);
  }
  keep(left);
}

/** A challenge's board, or null when the server can't be reached. */
export async function board(
  kind: ChallengeKind,
  key: string,
): Promise<{ rows: Row[]; total: number } | null> {
  try {
    const res = await fetch(`${SERVER}/scores?${new URLSearchParams({ kind, key })}`);
    return res.ok ? ((await res.json()) as { rows: Row[]; total: number }) : null;
  } catch {
    return null;
  }
}
