// The replay file (REPLAY-001, tech spec §12): the seed, city and rules a run started from, every command with its
// tick, and what it ended as. A `.headway` file is this as JSON. Decoding treats the text as untrusted and never throws.
import { CITIES } from '@/content/cities';
import type { Game } from '@/engine/game';
import { SYMBOLS, validateCity } from '@/sim/city';
import { hashWorld } from '@/sim/hash';
import { rulesErrors } from '@/sim/modes';
import type { CityConfig, Command, GameOverSummary, ModeRules } from '@/sim/types';

declare const __APP_VERSION__: string; // package.json's version, set by vite.config.ts

export interface ReplayFile {
  v: 1;
  /** The build that recorded it: another build may play it out differently (tech spec §12). */
  appVersion: string;
  seed: number;
  cityId: string;
  /** The map itself when it isn't one of the game's cities: a City Creator map (MODE-004). */
  city?: CityConfig;
  /** The rules the run started with. */
  rules: ModeRules;
  log: Game['log'];
  summary: GameOverSummary;
  /** hashWorld at the end: a replay that doesn't reach it has desynced. */
  finalHash: string;
  /** ms since 1970 */
  createdAt: number;
}

export type Decoded = { ok: true; replay: ReplayFile } | { ok: false; errors: string[] };

/** Far past any real game (about 10 KB), short of a file that would hang the page. */
export const MAX_BYTES = 2_000_000;
export const EXTENSION = '.headway';

/**
 * The replay of a finished run, or null while it's still going.
 * World.rules must still be the rules the run started with: nothing changes them mid-run (D-111).
 */
export function replayOf(game: Pick<Game, 'world' | 'log'>, createdAt = Date.now()): ReplayFile | null {
  const w = game.world;
  if (!w.over) return null;
  return {
    v: 1,
    appVersion: __APP_VERSION__,
    seed: w.seed,
    cityId: w.cityId,
    ...(!Object.hasOwn(CITIES, w.cityId) && { city: w.city }),
    rules: w.rules,
    log: [...game.log],
    summary: w.over,
    finalHash: hashWorld(w),
    createdAt,
  };
}

export const encodeReplay = (r: ReplayFile): string => JSON.stringify(r);

type Check = (v: unknown) => boolean;
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const count: Check = (v) => Number.isSafeInteger(v) && (v as number) >= 0; // ticks, ids, tallies
const ids: Check = (v) => Array.isArray(v) && v.every(count);
const bool: Check = (v) => typeof v === 'boolean';
const end: Check = (v) => v === 'head' || v === 'tail';
const optional =
  (c: Check): Check =>
  (v) =>
    v === undefined || c(v);
const finite: Check = (v) => typeof v === 'number' && Number.isFinite(v);
const vec: Check = (v) => isObj(v) && finite(v.x) && finite(v.y);

// The fields each command must have. The mapped type makes a new command a compile error until it's here.
const COMMANDS: { [T in Command['t']]: Record<string, Check> } = {
  'line.create': { stops: ids },
  'line.extend': { line: count, end, stop: count },
  'line.insert': { line: count, after: count, stop: count },
  'line.removeStop': { line: count, stop: count },
  'line.truncate': { line: count, end },
  'line.delete': { line: count },
  'line.replaceStops': { line: count, stops: ids, loop: bool },
  'train.add': { line: count, near: count },
  'train.move': { train: count, line: count, near: count },
  'train.remove': { train: count },
  'train.kind': { train: count, kind: (v) => v === 'standard' || v === 'bullet' },
  'car.add': { train: count },
  'car.remove': { train: count },
  'interchange.place': { station: count },
  'interchange.remove': { station: count },
  'upgrade.choose': { pick: (v) => v === 0 || v === 1 },
  'zen.station': {
    op: (v) => v === 'add' || v === 'move' || v === 'remove',
    id: optional(count),
    pos: optional(vec),
    symbol: optional((v) => SYMBOLS.includes(v as never)),
  },
  'zen.demand': { scale: finite },
  'run.end': {},
};

const command: Check = (c) => {
  if (!isObj(c) || typeof c.t !== 'string' || !Object.hasOwn(COMMANDS, c.t)) return false;
  return Object.entries(COMMANDS[c.t as Command['t']]).every(([k, ok]) => ok(c[k]));
};

const summary: Check = (s) =>
  isObj(s) &&
  count(s.score) &&
  count(s.ticks) &&
  (s.cause === null || count(s.cause)) &&
  (s.result === undefined || s.result === 'won' || s.result === 'outOfTime') &&
  ids(s.busiest) &&
  Array.isArray(s.topLines) &&
  s.topLines.every(
    (l) => isObj(l) && count(l.line) && typeof l.share === 'number' && l.share >= 0 && l.share <= 1,
  ) &&
  Array.isArray(s.weekly) &&
  s.weekly.every(
    (x) => isObj(x) && count(x.delivered) && count(x.waiting) && count(x.lines) && count(x.trains),
  );

/** A replay from untrusted text, or every reason it isn't one. Never throws. */
export function decodeReplay(text: string): Decoded {
  if (text.length > MAX_BYTES) return { ok: false, errors: ['too large to be a replay'] };
  let x: unknown;
  try {
    x = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['not a replay file'] };
  }
  if (!isObj(x)) return { ok: false, errors: ['not a replay file'] };
  if (x.v !== 1)
    return { ok: false, errors: [count(x.v) ? 'made by a newer version of the game' : 'not a replay file'] };

  const errors: string[] = [];
  const need = (ok: boolean, why: string) => ok || errors.push(why);
  need(typeof x.appVersion === 'string' && x.appVersion.length <= 40, 'appVersion: missing');
  need(
    count(x.seed) && (x.seed as number) <= 0xffffffff,
    'seed: must be a whole number from 0 to 4294967295',
  );
  // A built-in city by its id, or a player's map carried whole and checked as strictly as a shared one
  const map = x.city === undefined ? null : validateCity(x.city, 'strict');
  if (map)
    need(map.ok && map.city.id === x.cityId && !Object.hasOwn(CITIES, x.cityId), 'city: not a valid map');
  else
    need(
      typeof x.cityId === 'string' && Object.hasOwn(CITIES, x.cityId),
      'cityId: no such city in this version',
    );
  errors.push(...rulesErrors(x.rules));
  const log = Array.isArray(x.log) ? (x.log as unknown[]) : [];
  need(Array.isArray(x.log), 'log: must be a list');
  let last = 0;
  const bad = log.findIndex((e) => {
    if (!isObj(e) || !count(e.tick) || (e.tick as number) < last || !command(e.cmd)) return true;
    last = e.tick as number;
    return false;
  });
  need(bad < 0, `log[${bad}]: not a command in tick order`);
  need(summary(x.summary), 'summary: not a game summary');
  need(
    typeof x.finalHash === 'string' && /^[0-9a-f]{16}$/.test(x.finalHash),
    'finalHash: must be 16 hex digits',
  );
  need(finite(x.createdAt) && (x.createdAt as number) >= 0, 'createdAt: must be a time');
  if (errors.length) return { ok: false, errors };

  const { appVersion, seed, cityId, rules, summary: s, finalHash, createdAt } = x;
  return {
    ok: true,
    replay: {
      v: 1,
      appVersion,
      seed,
      cityId,
      ...(map?.ok && { city: map.city }),
      rules,
      log,
      summary: s,
      finalHash,
      createdAt,
    } as ReplayFile,
  };
}

/** The map a replay was played on. */
export const cityOf = (r: Pick<ReplayFile, 'cityId' | 'city'>): CityConfig => r.city ?? CITIES[r.cityId]!;

/** An uploaded `.headway` file, decoded. Never throws. */
export async function readReplay(file: Blob): Promise<Decoded> {
  if (file.size > MAX_BYTES) return { ok: false, errors: ['too large to be a replay'] };
  try {
    return decodeReplay(await file.text());
  } catch {
    return { ok: false, errors: ["the file couldn't be read"] };
  }
}

/** Saves the replay as a `.headway` download: "verrow-1842-seed123.headway". */
export function downloadReplay(r: ReplayFile): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([encodeReplay(r)], { type: 'application/json' }));
  a.download = `${r.cityId}-${r.summary.score}-seed${r.seed}${EXTENSION}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 0); // after the click has started the download
}
