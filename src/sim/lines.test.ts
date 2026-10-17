import { beforeEach, describe, expect, test, vi } from 'vitest';
import { applyCommand } from './commands';
import { grant, inventoryInvariant } from './inventory';
import { lineInvariant } from './lines';
import { int, pick, seedStreams } from './rng';
import { makeWorld } from './testing';
import type { Command, Id, SimEvent, World } from './types';

// Stand-in river until LINE-002: stations 1–3 are on the west bank, 4–6 on the east,
// and every segment between the banks costs one crossing.
const EAST = new Set<Id>([4, 5, 6]);
vi.mock('./validate', () => ({
  lineCrossings: (_w: World, stops: readonly Id[], loop: boolean) => {
    let n = 0;
    for (let i = 0; i < stops.length - (loop ? 0 : 1); i++) {
      if (EAST.has(stops[i]!) !== EAST.has(stops[(i + 1) % stops.length]!)) n++;
    }
    return n;
  },
}));

let w: World;
let ev: SimEvent[];
beforeEach(() => {
  w = makeWorld({ stations: [1, 2, 3, 4, 5, 6].map((i): ['res', number, number] => ['res', i * 100, 0]) });
});

/** Apply one command; returns its rejection reason, or 'ok'. */
function run(cmd: Command): string {
  ev = [];
  applyCommand(w, cmd, ev);
  const r = ev.find((e) => e.e === 'rejected');
  return r && r.e === 'rejected' ? r.reason : 'ok';
}
const line = (id: Id) => w.lines.find((l) => l.id === id)!;
const healthy = () => expect([...lineInvariant(w), ...inventoryInvariant(w)]).toEqual([]);

describe('line.create', () => {
  test('creates the line in the lowest free slot, spends a line and emits netChanged once', () => {
    expect(run({ t: 'line.create', stops: [1, 2, 3] })).toBe('ok');
    expect(w.lines).toEqual([{ id: 7, slot: 0, stops: [1, 2, 3], loop: false, crossings: 0 }]);
    expect(w.inv.lines).toBe(2);
    expect(w.netVersion).toBe(1);
    expect(ev).toEqual([{ tick: 0, e: 'netChanged', cause: 'line.create' }]);
    healthy();
  });

  test('reuses the lowest freed slot', () => {
    for (const stops of [
      [1, 2],
      [2, 3],
      [3, 1],
    ])
      run({ t: 'line.create', stops });
    run({ t: 'line.delete', line: w.lines[1]!.id }); // slot 1
    run({ t: 'line.create', stops: [1, 3] });
    expect(w.lines.map((l) => l.slot)).toEqual([0, 2, 1]);
    healthy();
  });

  test.each<[Command, string]>([
    [{ t: 'line.create', stops: [1] }, 'tooShort'],
    [{ t: 'line.create', stops: [1, 2, 1] }, 'duplicateStop'],
  ])('%o is rejected with %s', (cmd, reason) => {
    expect(run(cmd)).toBe(reason);
    expect(w.lines).toEqual([]);
  });

  test('needs a free line and respects a challenge line cap', () => {
    for (const stops of [
      [1, 2],
      [2, 3],
      [3, 1],
    ])
      run({ t: 'line.create', stops });
    expect(run({ t: 'line.create', stops: [1, 3] })).toBe('noLineSlot');
    w = { ...w, lines: [], inv: { ...w.inv, lines: 3 }, rules: { ...w.rules, lineCap: 0 } };
    expect(run({ t: 'line.create', stops: [1, 2] })).toBe('noLineSlot');
  });

  test('pays for crossings, and is refused without enough', () => {
    expect(run({ t: 'line.create', stops: [1, 4, 2] })).toBe('ok'); // two crossings
    expect(w.inv.crossings).toBe(0);
    expect(run({ t: 'line.create', stops: [3, 5] })).toBe('noCrossing');
    expect(w.inv.lines).toBe(2); // nothing spent on the refused line
    healthy();
  });
});

describe('editing a line', () => {
  beforeEach(() => {
    run({ t: 'line.create', stops: [1, 2, 3] });
  }); // line 7

  test('extends at either end', () => {
    expect(run({ t: 'line.extend', line: 7, end: 'tail', stop: 4 })).toBe('ok');
    expect(run({ t: 'line.extend', line: 7, end: 'head', stop: 5 })).toBe('ok');
    expect(line(7).stops).toEqual([5, 1, 2, 3, 4]);
    expect(w.inv.crossings).toBe(0); // 5→1 and 3→4 each cross
    healthy();
  });

  test('extending onto the other terminus closes a loop; a 2-stop loop is too short', () => {
    expect(run({ t: 'line.extend', line: 7, end: 'tail', stop: 2 })).toBe('duplicateStop');
    expect(run({ t: 'line.extend', line: 7, end: 'tail', stop: 1 })).toBe('ok');
    expect(line(7).loop).toBe(true);
    expect(run({ t: 'line.extend', line: 7, end: 'tail', stop: 4 })).toBe('notAllowed'); // loops can't be extended
    run({ t: 'line.create', stops: [4, 5] });
    expect(run({ t: 'line.extend', line: w.lines.at(-1)!.id, end: 'head', stop: 5 })).toBe('tooShort');
    healthy();
  });

  test('removing a stop from a loop opens it there, and closing again round-trips', () => {
    run({ t: 'line.extend', line: 7, end: 'tail', stop: 4 }); // 1 2 3 4
    run({ t: 'line.extend', line: 7, end: 'tail', stop: 1 }); // loop
    expect(run({ t: 'line.removeStop', line: 7, stop: 2 })).toBe('ok');
    expect(line(7)).toMatchObject({ stops: [3, 4, 1], loop: false });
    expect(run({ t: 'line.extend', line: 7, end: 'head', stop: 1 })).toBe('ok');
    expect(line(7)).toMatchObject({ stops: [3, 4, 1], loop: true });
    healthy();
  });

  test("inserts between stops, or on a loop's closing segment, and pays for new crossings", () => {
    expect(run({ t: 'line.insert', line: 7, after: 0, stop: 4 })).toBe('ok'); // 1 4 2 3: two crossings
    expect(line(7).stops).toEqual([1, 4, 2, 3]);
    expect(w.inv.crossings).toBe(0);
    expect(run({ t: 'line.insert', line: 7, after: 1, stop: 5 })).toBe('ok'); // 1 4 5 2 3 still crosses twice: free
    expect(run({ t: 'line.insert', line: 7, after: 3, stop: 6 })).toBe('noCrossing'); // 1 4 5 2 6 3 would cross 4 times
    expect(run({ t: 'line.insert', line: 7, after: 4, stop: 6 })).toBe('notAllowed'); // past the last gap
    expect(run({ t: 'line.insert', line: 7, after: 0, stop: 2 })).toBe('duplicateStop');
    healthy();
  });

  test('removing a stop refunds crossings; leaving fewer than 2 stops deletes the line', () => {
    run({ t: 'line.insert', line: 7, after: 0, stop: 4 });
    expect(run({ t: 'line.removeStop', line: 7, stop: 4 })).toBe('ok');
    expect(w.inv.crossings).toBe(2);
    expect(run({ t: 'line.removeStop', line: 7, stop: 5 })).toBe('notAllowed'); // not on this line
    run({ t: 'line.removeStop', line: 7, stop: 1 });
    expect(run({ t: 'line.removeStop', line: 7, stop: 2 })).toBe('ok');
    expect(w.lines).toEqual([]);
    expect(w.inv.lines).toBe(3);
    healthy();
  });

  test('truncates from either end, but not on a loop', () => {
    expect(run({ t: 'line.truncate', line: 7, end: 'head' })).toBe('ok');
    expect(line(7).stops).toEqual([2, 3]);
    expect(run({ t: 'line.truncate', line: 7, end: 'tail' })).toBe('ok');
    expect(w.lines).toEqual([]);
    run({ t: 'line.create', stops: [1, 2, 3] });
    const loop = w.lines.at(-1)!.id;
    run({ t: 'line.extend', line: loop, end: 'tail', stop: 1 });
    expect(run({ t: 'line.truncate', line: loop, end: 'head' })).toBe('notAllowed');
    healthy();
  });

  test('replaceStops swaps in a whole new stop list at once, paying or refunding the crossing difference', () => {
    const v = w.netVersion;
    expect(run({ t: 'line.replaceStops', line: 7, stops: [4, 2, 3, 5], loop: false })).toBe('ok'); // 4→2, 3→5 cross
    expect(line(7)).toMatchObject({ stops: [4, 2, 3, 5], loop: false, crossings: 2 });
    expect(w.netVersion).toBe(v + 1);
    expect(ev.filter((e) => e.e === 'netChanged')).toEqual([
      { tick: 0, e: 'netChanged', cause: 'line.replaceStops' },
    ]);
    expect(run({ t: 'line.replaceStops', line: 7, stops: [2, 3], loop: false })).toBe('ok');
    expect(w.inv.crossings).toBe(2); // both refunded
    expect(run({ t: 'line.replaceStops', line: 7, stops: [1, 2, 3], loop: true })).toBe('ok');
    expect(line(7)).toMatchObject({ stops: [1, 2, 3], loop: true });
    healthy();
  });

  test('replaceStops refuses what would be an invalid line, and never deletes one', () => {
    const before = structuredClone(line(7));
    expect(run({ t: 'line.replaceStops', line: 7, stops: [1], loop: false })).toBe('tooShort');
    expect(run({ t: 'line.replaceStops', line: 7, stops: [1, 2], loop: true })).toBe('tooShort');
    expect(run({ t: 'line.replaceStops', line: 7, stops: [1, 2, 1], loop: false })).toBe('duplicateStop');
    expect(run({ t: 'line.replaceStops', line: 7, stops: [1, 99], loop: false })).toBe('unknownId');
    expect(run({ t: 'line.replaceStops', line: 7, stops: [4, 1, 5, 2, 6], loop: false })).toBe('noCrossing');
    expect(line(7)).toEqual(before);
    healthy();
  });

  test('delete refunds the line and its crossings', () => {
    run({ t: 'line.extend', line: 7, end: 'tail', stop: 4 });
    expect(w.inv).toMatchObject({ lines: 2, crossings: 1 });
    expect(run({ t: 'line.delete', line: 7 })).toBe('ok');
    expect(w.inv).toMatchObject({ lines: 3, crossings: 2 });
    healthy();
  });

  test('with lockLines, every edit is refused but new lines are allowed', () => {
    w.rules.lockLines = true;
    const edits: Command[] = [
      { t: 'line.extend', line: 7, end: 'tail', stop: 4 },
      { t: 'line.insert', line: 7, after: 0, stop: 4 },
      { t: 'line.removeStop', line: 7, stop: 2 },
      { t: 'line.truncate', line: 7, end: 'head' },
      { t: 'line.delete', line: 7 },
      { t: 'line.replaceStops', line: 7, stops: [3, 2], loop: false },
    ];
    for (const cmd of edits) expect(run(cmd)).toBe('locked');
    expect(run({ t: 'line.create', stops: [4, 5] })).toBe('ok');
  });
});

// 10 000 random commands, valid and invalid, plus the occasional upgrade.
test('line and inventory invariants hold, and netVersion moves exactly once per accepted edit', () => {
  const r = seedStreams(77).map;
  const station = () => (int(r, 0, 15) === 0 ? 99 : int(r, 1, 6)); // sometimes unknown
  const anyLine = () => (w.lines.length && int(r, 0, 9) > 0 ? pick(r, w.lines).id : 99);
  const end = () => pick(r, ['head', 'tail'] as const);
  const make: (() => Command)[] = [
    () => ({ t: 'line.create', stops: Array.from({ length: int(r, 1, 4) }, station) }),
    () => ({ t: 'line.extend', line: anyLine(), end: end(), stop: station() }),
    () => ({ t: 'line.insert', line: anyLine(), after: int(r, 0, 5) - 1, stop: station() }),
    () => ({ t: 'line.removeStop', line: anyLine(), stop: station() }),
    () => ({ t: 'line.truncate', line: anyLine(), end: end() }),
    () => ({ t: 'line.delete', line: anyLine() }),
    () => ({
      t: 'line.replaceStops',
      line: anyLine(),
      stops: Array.from({ length: int(r, 1, 5) }, station),
      loop: int(r, 0, 2) === 0,
    }),
  ];
  let accepted = 0;
  let sawLoop = false;
  for (let i = 0; i < 10_000; i++) {
    if (int(r, 0, 49) === 0) grant(w, pick(r, ['lines', 'crossings'] as const));
    const before = w.netVersion;
    const result = run(pick(r, make)());
    if (result === 'ok') accepted++;
    sawLoop ||= w.lines.some((l) => l.loop);
    expect(w.netVersion - before, `command ${i}`).toBe(result === 'ok' ? 1 : 0);
    expect(ev.filter((e) => e.e === 'netChanged')).toHaveLength(result === 'ok' ? 1 : 0);
    expect([...lineInvariant(w), ...inventoryInvariant(w)], `after command ${i}`).toEqual([]);
  }
  expect(accepted).toBeGreaterThan(1000); // the run really edited lines, not just collected rejections
  expect(sawLoop).toBe(true);
});
