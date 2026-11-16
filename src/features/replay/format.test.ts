import { describe, expect, test } from 'vitest';
import { CITIES } from '@/content/cities';
import { playUntil } from '@/sim/bot';
import { TICKS_PER_WEEK } from '@/sim/clock';
import { rulesFor } from '@/sim/modes';
import { int, pick, seedStreams } from '@/sim/rng';
import type { Command } from '@/sim/types';
import { createWorld } from '@/sim/world';
import { decodeReplay, encodeReplay, MAX_BYTES, readReplay, replayOf } from './format';

/** A bot game on Verrow, played to game over. */
function botGame(seed: number) {
  const world = createWorld(seed, CITIES.verrow!, rulesFor('classic'));
  const log: { tick: number; cmd: Command }[] = [];
  playUntil(world, 40 * TICKS_PER_WEEK, log);
  return { world, log };
}
const GAMES = Array.from({ length: 20 }, (_, i) => botGame(i + 1));
const FILE = replayOf(GAMES[0]!, 1_765_000_000_000)!;
const text = encodeReplay(FILE);
const edit = (change: (r: Record<string, unknown>) => void) => {
  const r = JSON.parse(text) as Record<string, unknown>;
  change(r);
  return decodeReplay(JSON.stringify(r));
};
const errorsOf = (d: ReturnType<typeof decodeReplay>) => (d.ok ? [] : d.errors);

test('every finished game makes a replay that decodes to the same file', () => {
  for (const g of GAMES) {
    expect(g.world.status).toBe('over');
    const r = replayOf(g)!;
    expect(r.summary).toBe(g.world.over);
    expect(r.log).toHaveLength(g.log.length);
    expect(decodeReplay(encodeReplay(r))).toEqual({ ok: true, replay: r });
  }
});

test('a run still going has no replay yet', () => {
  const world = createWorld(1, CITIES.verrow!, rulesFor('classic'));
  expect(replayOf({ world, log: [] })).toBeNull();
});

test('a game of about 10 weeks is under 10 KB', () => {
  const longest = GAMES.reduce((a, g) => (g.world.tick > a.world.tick ? g : a));
  expect(longest.world.tick).toBeGreaterThanOrEqual(9 * TICKS_PER_WEEK);
  for (const g of GAMES) expect(encodeReplay(replayOf(g)!).length).toBeLessThan(10_000);
});

describe('malformed files are refused with reasons', () => {
  test.each([
    ['', ['not a replay file']],
    ['{', ['not a replay file']],
    ['[]', ['not a replay file']],
    ['null', ['not a replay file']],
    ['{"v":2}', ['made by a newer version of the game']],
    ['{"v":"1"}', ['not a replay file']],
  ])('%j', (input, errors) => expect(decodeReplay(input)).toEqual({ ok: false, errors }));

  test.each<[string, (r: Record<string, unknown>) => void, string]>([
    ['unknown city', (r) => (r.cityId = 'atlantis'), 'cityId: no such city in this version'],
    ['inherited key as city', (r) => (r.cityId = 'constructor'), 'cityId: no such city in this version'],
    ['seed out of range', (r) => (r.seed = 2 ** 32), 'seed: must be a whole number from 0 to 4294967295'],
    ['unknown rule', (r) => ((r.rules as Record<string, unknown>).fly = true), 'rules.fly: unknown rule'],
    [
      'bad rule value',
      (r) => ((r.rules as Record<string, unknown>).upgrades = 'daily'),
      'rules.upgrades: invalid value',
    ],
    ['missing rules', (r) => delete r.rules, 'rules: must be an object'],
    [
      'unknown command',
      (r) => (r.log as unknown[]).splice(1, 0, { tick: 15, cmd: { t: 'line.fly' } }),
      'log[1]: not a command in tick order',
    ],
    [
      'bad command field',
      (r) => ((r.log as { cmd: Record<string, unknown> }[])[0]!.cmd.stops = 'abc'),
      'log[0]: not a command in tick order',
    ],
    [
      'ticks out of order',
      (r) => (r.log as { tick: number }[]).push({ tick: 0, cmd: { t: 'line.delete', line: 1 } } as never),
      `log[${FILE.log.length}]: not a command in tick order`,
    ],
    ['log not a list', (r) => (r.log = {}), 'log: must be a list'],
    [
      'bad summary',
      (r) => ((r.summary as Record<string, unknown>).score = -1),
      'summary: not a game summary',
    ],
    ['bad hash', (r) => (r.finalHash = 'abc'), 'finalHash: must be 16 hex digits'],
    ['no date', (r) => delete r.createdAt, 'createdAt: must be a time'],
  ])('%s', (_, change, error) => expect(errorsOf(edit(change))).toEqual([error]));

  test('every problem is listed', () => {
    const d = edit((r) => {
      r.seed = -1;
      r.finalHash = null;
    });
    expect(errorsOf(d)).toHaveLength(2);
  });

  test('a huge file is refused before it is read', async () => {
    expect(await readReplay(new Blob(['x'.repeat(MAX_BYTES + 1)]))).toEqual({
      ok: false,
      errors: ['too large to be a replay'],
    });
    expect(await readReplay(new Blob([text]))).toEqual({ ok: true, replay: FILE });
  });

  test('keys that are not part of the format are dropped', () => {
    const d = edit((r) => (r.extra = 'x'));
    expect(d.ok && Object.keys(d.replay)).toEqual(Object.keys(FILE));
  });
});

test('decoding never throws, whatever the file holds', () => {
  const rng = seedStreams(7).map;
  const junk = [null, true, -1, 0.5, 1e300, '', 'x', [], {}, [1, 'a'], { t: 'line.create' }];
  type Node = Record<string, unknown> | unknown[];
  for (let i = 0; i < 3000; i++) {
    const r = JSON.parse(text) as Node;
    // Walk to a random spot and put junk there, a few times over
    for (let n = int(rng, 1, 4); n > 0; n--) {
      let at: Node = r;
      for (;;) {
        const keys = Object.keys(at);
        if (!keys.length) break;
        const k = pick(rng, keys);
        const v = (at as Record<string, unknown>)[k];
        if (typeof v === 'object' && v !== null && int(rng, 0, 3) > 0) at = v as Node;
        else {
          (at as Record<string, unknown>)[k] = structuredClone(pick(rng, junk));
          break;
        }
      }
    }
    const s = JSON.stringify(r);
    expect(() => decodeReplay(s)).not.toThrow();
    expect(() => decodeReplay(s.slice(0, int(rng, 0, s.length)))).not.toThrow();
  }
});
