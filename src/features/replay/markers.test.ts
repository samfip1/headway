// Timeline markers (REPLAY-005): taken from a bot game's events and from a scripted one, where a refused edit and
// an accepted one share a tick.
import { expect, test } from 'vitest';
import { CITIES } from '@/content/cities';
import { createGame } from '@/engine/game';
import { playUntil } from '@/sim/bot';
import { TICKS_PER_WEEK } from '@/sim/clock';
import { rulesFor } from '@/sim/modes';
import { stationName } from '@/sim/names';
import type { Command, SimEvent } from '@/sim/types';
import { createWorld } from '@/sim/world';
import { replayOf, type ReplayFile } from './format';
import { BREAKDOWN_TICKS, MAX_MARKERS, shown } from './markers';
import { runReplay } from './runner';
import { Seeker } from './seek';

const world = createWorld(4, CITIES.verrow!, rulesFor('classic'));
const log: { tick: number; cmd: Command }[] = [];
playUntil(world, 40 * TICKS_PER_WEEK, log);
const FILE = replayOf({ world, log })!;
const END = FILE.summary.ticks;
const EVENTS: SimEvent[] = [];
runReplay(FILE, { onTick: (_w, ev) => void EVENTS.push(...ev) });
const count = (e: SimEvent['e']) => EVENTS.filter((x) => x.e === e).length;

test('a bot game: every station, pick and overcrowding, the end last, edits folded, in order', () => {
  const s = new Seeker(FILE);
  s.seek(END);
  const m = s.marks.markers;
  const of = (k: string) => m.filter((x) => x.kind === k);
  expect(of('station')).toHaveLength(count('stationSpawned'));
  expect(of('upgrade')).toHaveLength(count('upgradeApplied'));
  expect(of('crowd')).toHaveLength(count('crowdStart'));
  expect(m.at(-1)).toMatchObject({ kind: 'over', tick: END, station: FILE.summary.cause });
  expect(m.at(-1)!.text).toMatch(/ couldn't cope$/);
  expect(of('edit').length).toBeGreaterThan(0);
  for (const e of of('edit')) expect(e.text).toMatch(/^(Line \d+ |Interchange at )/);
  // Edits within 2 s of each other are one marker; the picks and stations are each their own
  const edits = of('edit');
  for (let i = 1; i < edits.length; i++) expect(edits[i]!.tick - edits[i - 1]!.tick).toBeGreaterThan(60);
  expect(edits.reduce((n, e) => n + 1 + e.more, 0)).toBeGreaterThanOrEqual(edits.length);
  for (let i = 1; i < m.length; i++) expect(m[i]!.tick).toBeGreaterThanOrEqual(m[i - 1]!.tick);
  // The failing station's queue, once a second over the last 2 minutes
  const q = s.marks.queue;
  expect(q[0]!.tick).toBeGreaterThanOrEqual(END - BREAKDOWN_TICKS);
  expect(q[0]!.tick).toBeLessThan(END - BREAKDOWN_TICKS + 30);
  for (let i = 1; i < q.length; i++) expect(q[i]!.tick - q[i - 1]!.tick).toBeLessThanOrEqual(30);
  expect(q.at(-1)!.tick).toBe(END);
  expect(q.some((x) => x.waiting > 0)).toBe(true);
});

test('seeking back and on again adds nothing twice', () => {
  const s = new Seeker(FILE);
  s.seek(END);
  const n = s.marks.markers.length;
  s.seek(100);
  s.seek(END);
  expect(s.marks.markers).toHaveLength(n);
});

test('over 200 markers, line edits are left off the timeline', () => {
  const many = Array.from({ length: MAX_MARKERS + 1 }, (_, i) => ({
    kind: i % 2 ? ('edit' as const) : ('station' as const),
    tick: i,
    text: '',
    more: 0,
  }));
  expect(shown(many).every((x) => x.kind === 'station')).toBe(true);
  expect(shown(many.slice(0, 10))).toHaveLength(10);
});

test('a refused edit and an accepted one at the same tick: the marker names the accepted one', () => {
  const clock = { request: () => 0, cancel: () => {} };
  const doc = {
    visibilityState: 'visible' as const,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const rules = rulesFor('classic');
  const g = createGame({ cityId: 'verrow', rules, seed: 9, clock, doc });
  g.stepTicks(30); // the first stations
  const [a, b, c] = g.world.stations;
  g.queue({ t: 'line.create', stops: [a!.id, b!.id] });
  const line = g.world.lines[0]!.id;
  g.stepTicks(100);
  g.queue({ t: 'line.extend', line, end: 'tail', stop: 99_999 }); // no such station: refused
  g.queue({ t: 'line.extend', line, end: 'tail', stop: c!.id });
  g.stepTicks(70);
  const file: ReplayFile = {
    v: 1,
    appVersion: 'test',
    seed: 9,
    cityId: 'verrow',
    rules,
    log: [...g.log],
    summary: { score: 0, ticks: 200, cause: null, busiest: [], topLines: [], weekly: [] },
    finalHash: '0'.repeat(16),
    createdAt: 0,
  };
  g.dispose();
  const s = new Seeker(file);
  s.seek(200);
  const edits = s.marks.markers.filter((m) => m.kind === 'edit');
  expect(edits.map((m) => m.text)).toEqual(['Line 1 opened', `Line 1 extended to ${stationName(9, c!)}`]);
  expect(edits[1]).toMatchObject({ tick: 131, station: c!.id, line });
});
