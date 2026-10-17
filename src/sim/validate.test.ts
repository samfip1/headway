import { expect, test } from 'vitest';
import { applyCommand, previewEdit } from './commands';
import { crossingsForPolyline } from './geometry';
import { inventoryInvariant } from './inventory';
import { legsFor, linePath } from './line-geometry';
import { lineInvariant } from './lines';
import { int, pick, seedStreams } from './rng';
import { fixtureCity, makeWorld, run } from './testing';
import type { Command, SimEvent, World } from './types';
import { lineCrossings } from './validate';

// fixtureCity: a river at x 560–600. A second river at y 400–420 for two-crossing paths.
const twoRivers = {
  ...fixtureCity(),
  water: [
    ...fixtureCity().water,
    [
      { x: 0, y: 400 },
      { x: 1000, y: 400 },
      { x: 1000, y: 420 },
      { x: 0, y: 420 },
    ],
  ],
};

test('a straight segment over the river costs 1', () => {
  const w = makeWorld({
    stations: [
      ['res', 500, 100],
      ['off', 700, 100],
    ],
  });
  expect(lineCrossings(w, [1, 2], false)).toBe(1);
});

test('a loop pays for its closing segment too', () => {
  const w = makeWorld({
    stations: [
      ['res', 100, 100],
      ['off', 300, 100],
      ['ret', 800, 200],
    ],
  });
  expect(lineCrossings(w, [1, 2, 3], false)).toBe(1);
  expect(lineCrossings(w, [1, 2, 3], true)).toBe(2);
});

test('a diagonal-then-straight segment costs 2 when both legs cross water', () => {
  // The diagonal leg crosses the y 400–420 river, then the straight leg east crosses the x 560–600 one.
  const w = makeWorld({
    city: twoRivers,
    stations: [
      ['res', 200, 200],
      ['off', 900, 450],
    ],
  });
  const path = linePath(w, [1, 2], false);
  expect(path).toEqual([
    { x: 200, y: 200 },
    { x: 450, y: 450 },
    { x: 900, y: 450 },
  ]);
  expect(lineCrossings(w, [1, 2], false)).toBe(2);
});

test('an extension over water fails without crossings, and delete refunds the exact count', () => {
  const w = makeWorld({
    stations: [
      ['res', 100, 100],
      ['off', 300, 100],
      ['ret', 800, 100],
    ],
    lines: [[0, 1]],
  });
  w.inv.crossings = 0; // test setup: as if both had been spent elsewhere
  w.inv.owned.crossings = 0;
  const ev: SimEvent[] = [];
  applyCommand(w, { t: 'line.extend', line: 4, end: 'tail', stop: 3 }, ev);
  expect(ev).toEqual([{ tick: 0, e: 'rejected', cmd: 'line.extend', reason: 'noCrossing' }]);

  const w2 = makeWorld({
    city: twoRivers,
    stations: [
      ['res', 200, 200],
      ['off', 900, 450],
    ],
    lines: [[0, 1]],
  });
  expect(w2.inv.crossings).toBe(0); // both spent
  applyCommand(w2, { t: 'line.delete', line: 3 }, []);
  expect(w2.inv.crossings).toBe(2);
});

// LINE-003 acceptance: the drawn geometry and the crossing price never disagree.
test('property: across 500 random networks, the cost equals the crossings on the drawn centre line', () => {
  const r = seedStreams(12).map;
  for (let n = 0; n < 500; n++) {
    const w = makeWorld({
      city: {
        ...twoRivers,
        start: { lines: 5, locos: 0, cars: 0, crossings: 20, interchanges: 0 },
        maxLines: 5,
      },
      stations: Array.from(
        { length: 6 },
        () => ['res', int(r, 10, 990), int(r, 10, 590)] as ['res', number, number],
      ).filter((s) => !(s[1] >= 560 && s[1] <= 600) && !(s[2] >= 400 && s[2] <= 420)),
    });
    const ids = w.stations.map((s) => s.id);
    if (ids.length < 3) continue;
    applyCommand(w, { t: 'line.create', stops: ids.slice(0, 3) }, []);
    applyCommand(w, { t: 'line.create', stops: ids.slice(1) }, []);
    for (const line of w.lines) {
      expect(line.crossings).toBe(crossingsForPolyline(linePath(w, line.stops, line.loop), w.city.water));
      expect(legsFor(w, line.id)!.stopAt).toHaveLength(line.stops.length);
    }
    expect([...lineInvariant(w), ...inventoryInvariant(w)]).toEqual([]);
  }
});

test('previewEdit: a rejection leaves the world untouched, and nothing is spent', () => {
  const w = makeWorld({
    stations: [
      ['res', 100, 100],
      ['off', 300, 100],
      ['ret', 800, 100],
    ],
    lines: [[0, 1]],
  });
  w.inv.crossings = 0;
  w.inv.owned.crossings = 0;
  const before = JSON.stringify(w);
  expect(previewEdit(w, { t: 'line.extend', line: 4, end: 'tail', stop: 3 })).toEqual({
    ok: false,
    reason: 'noCrossing',
    crossingDelta: 0,
  });
  expect(JSON.stringify(w)).toBe(before);
});

test('previewEdit never touches trains: no phantom train for a new line, no remap of running ones', () => {
  const w = makeWorld({
    city: { ...fixtureCity(), start: { lines: 3, locos: 3, cars: 0, crossings: 2, interchanges: 0 } },
    stations: [
      ['res', 100, 100],
      ['off', 300, 100],
      ['ret', 300, 300],
    ],
    lines: [[0, 1]], // gets a train, and two locomotives stay free
  });
  run(w, 90); // the train moves off its first stop
  const before = JSON.stringify(w);
  expect(previewEdit(w, { t: 'line.create', stops: [1, 3] }).ok).toBe(true);
  expect(previewEdit(w, { t: 'line.extend', line: 4, end: 'tail', stop: 3 }).ok).toBe(true);
  expect(JSON.stringify(w)).toBe(before);
});

// LINE-002 acceptance: preview and apply agree, previews never mutate, and crossings are conserved.
test('property: previewEdit and applyCommand agree on 1 000 random edits', () => {
  const r = seedStreams(21).map;
  const city = {
    ...twoRivers,
    start: { lines: 3, locos: 0, cars: 0, crossings: 3, interchanges: 0 },
    maxLines: 3,
  };
  const dry = (x: number, y: number) => !(x >= 550 && x <= 610) && !(y >= 390 && y <= 430);
  let w: World = makeWorld({ city });
  const kinds = { ok: 0, rejected: 0, spent: 0, refunded: 0 };
  for (let n = 0; n < 1000; n++) {
    if (n % 50 === 0) {
      const stations: ['res', number, number][] = [];
      while (stations.length < 8) {
        const [x, y] = [int(r, 10, 990), int(r, 10, 590)];
        if (dry(x, y)) stations.push(['res', x, y]);
      }
      w = makeWorld({ city, stations });
    }
    const ids = w.stations.map((s) => s.id);
    const line = w.lines.length ? pick(r, w.lines).id : 99;
    const cmd = pick<Extract<Command, { t: `line.${string}` }>>(r, [
      { t: 'line.create', stops: [pick(r, ids), pick(r, ids), pick(r, ids)].slice(0, int(r, 1, 3)) },
      { t: 'line.extend', line, end: pick(r, ['head', 'tail'] as const), stop: pick(r, ids) },
      { t: 'line.insert', line, after: int(r, 0, 3), stop: pick(r, ids) },
      { t: 'line.removeStop', line, stop: pick(r, ids) },
      { t: 'line.truncate', line, end: pick(r, ['head', 'tail'] as const) },
      { t: 'line.delete', line },
    ]);
    const before = JSON.stringify(w);
    const preview = previewEdit(w, cmd);
    expect(JSON.stringify(w)).toBe(before);

    const crossingsBefore = w.inv.crossings;
    const ev: SimEvent[] = [];
    applyCommand(w, cmd, ev);
    const rejected = ev.find((e) => e.e === 'rejected');
    expect(preview.ok).toBe(!rejected);
    if (rejected?.e === 'rejected') {
      expect(preview.reason).toBe(rejected.reason);
      expect(JSON.stringify(w)).toBe(before);
    }
    expect(preview.crossingDelta).toBe(crossingsBefore - w.inv.crossings);
    expect([...lineInvariant(w), ...inventoryInvariant(w)]).toEqual([]);
    kinds[
      !preview.ok
        ? 'rejected'
        : preview.crossingDelta > 0
          ? 'spent'
          : preview.crossingDelta < 0
            ? 'refunded'
            : 'ok'
    ]++;
  }
  // The run exercises every outcome, not just rejections.
  expect(Math.min(...Object.values(kinds))).toBeGreaterThan(20);
});
