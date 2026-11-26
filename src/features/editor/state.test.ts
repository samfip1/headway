import { describe, expect, it } from 'vitest';
import { SCENARIO_PRESETS } from '@/content/balance';
import { CITIES } from '@/content/cities';
import { validateCity } from '@/sim/city';
import {
  blankDraft,
  copyOf,
  dirty,
  open,
  previewWorld,
  place,
  presetOf,
  reduce,
  stationProblems,
  waterAt,
  type Action,
  type EditorState,
} from './state';

const run = (s: EditorState, ...actions: Action[]) => actions.reduce(reduce, s);
const lake = [
  { x: 100, y: 100 },
  { x: 300, y: 100 },
  { x: 300, y: 300 },
  { x: 100, y: 300 },
];

describe('editor state', () => {
  it('starts blank, or from a copy of a city that opens like any other', () => {
    const blank = blankDraft();
    expect(blank.water).toEqual([]);
    expect(validateCity(blank).ok).toBe(true);
    const copy = copyOf(CITIES.highmere!);
    expect(copy.name).toBe('Copy of Highmere');
    expect(copy.unlock).toBeUndefined();
    expect(copy.water).toEqual(CITIES.highmere!.water);
    expect(copy.water).not.toBe(CITIES.highmere!.water); // edits can't reach the real city
    expect(validateCity(copy).ok).toBe(true);
  });

  it('undoes and redoes every kind of edit, and knows when it is back where it opened', () => {
    const s0 = open({ ...blankDraft(), water: [lake, lake.map((p) => ({ x: p.x + 400, y: p.y }))] });
    const s1 = run(s0, { t: 'rename', name: '  Lowmarsh ' }, { t: 'water.delete', index: 0 });
    expect(s1.history.present.name).toBe('Lowmarsh');
    expect(s1.history.present.water).toHaveLength(1);
    expect(dirty(s1)).toBe(true);
    const s2 = run(s1, { t: 'undo' });
    expect(s2.history.present.water).toHaveLength(2);
    expect(s2.history.present.name).toBe('Lowmarsh');
    const s3 = run(s2, { t: 'undo' });
    expect(s3.history.present).toBe(s0.history.present);
    expect(dirty(s3)).toBe(false);
    expect(run(s3, { t: 'redo' }, { t: 'redo' }).history.present).toBe(s1.history.present);
  });

  it('takes no step for a rename to the same name or to nothing', () => {
    const s = open(blankDraft());
    expect(run(s, { t: 'rename', name: 'New map' }, { t: 'rename', name: '   ' })).toBe(s);
  });

  it('drops a selection the draft no longer has', () => {
    const s = run(open({ ...blankDraft(), water: [lake] }), {
      t: 'select',
      selection: { kind: 'water', index: 0 },
    });
    expect(s.selection).toEqual({ kind: 'water', index: 0 });
    const gone = run(s, { t: 'water.delete', index: 0 });
    expect(gone.selection).toBeNull();
    expect(run(gone, { t: 'select', selection: { kind: 'water', index: 0 } }).selection).toBeNull();
  });

  it('finds the water under a point, and previews the draft with no stations', () => {
    const draft = { ...blankDraft(), water: [lake] };
    expect(waterAt(draft, { x: 200, y: 200 })).toBe(0);
    expect(waterAt(draft, { x: 500, y: 200 })).toBeNull();
    const w = previewWorld(draft);
    expect(w.city).toEqual(draft);
    expect(w.stations).toEqual([]);
  });

  it('places, moves, reorders and deletes stations, each as one step, and the result is a valid city', () => {
    const at = (x: number, y: number): Action => ({ t: 'station.add', pos: { x, y }, symbol: 'res' });
    let s = run(open(blankDraft()), at(400, 400), at(600, 400), at(800, 400.4), at(1000, 400));
    const list = () => s.history.present.stations!;
    expect(list().map((p) => p.pos)).toEqual([
      { x: 400, y: 400 },
      { x: 600, y: 400 },
      { x: 800, y: 400 },
      { x: 1000, y: 400 },
    ]);
    expect(s.selection).toEqual({ kind: 'stations', ids: [3] }); // the new one is picked
    expect(s.history.past).toHaveLength(4);

    s = run(s, { t: 'stations.move', ids: [0, 1], by: { x: 0, y: 50 } });
    expect(list()[1]!.pos).toEqual({ x: 600, y: 450 });
    s = run(s, { t: 'station.set', index: 3, symbol: 'off', week: 4 });
    expect(list()[3]).toMatchObject({ symbol: 'off', week: 4 });
    s = run(s, { t: 'station.order', index: 3, to: 0 });
    expect(list()[0]!.symbol).toBe('off');
    expect(s.selection).toEqual({ kind: 'stations', ids: [0] });
    expect(validateCity(s.history.present).ok).toBe(true);

    s = run(s, { t: 'stations.delete', ids: [0, 2] });
    expect(list()).toHaveLength(2);
    expect(s.selection).toBeNull();
    s = run(s, { t: 'undo' }, { t: 'undo' });
    expect(list()[3]!.symbol).toBe('off');
    // No stations left means the map goes back to making them as it plays
    s = run(s, { t: 'redo' }, { t: 'redo' }, { t: 'stations.delete', ids: [0, 1] });
    expect(s.history.present.stations).toBeUndefined();
    // A move of nothing, or a set to the same, takes no step
    const same = run(s, { t: 'undo' });
    expect(run(same, { t: 'stations.move', ids: [0], by: { x: 0, y: 0 } })).toBe(same);
    expect(run(same, { t: 'station.set', index: 0, symbol: same.history.present.stations![0]!.symbol })).toBe(
      same,
    );
  });

  it('keeps places on the map and on the grid, and finds where the game would not put a station', () => {
    const draft = { ...blankDraft(), water: [lake] };
    expect(place(draft, { x: -20, y: 33.6 })).toEqual({ x: 0, y: 34 });
    expect(place(draft, { x: 44, y: 46 }, true)).toEqual({ x: 40, y: 50 });
    expect(place(draft, { x: 1e6, y: 1e6 })).toEqual({ x: draft.bounds.w, y: draft.bounds.h });
    expect(
      stationProblems(draft, [
        { x: 200, y: 200 },
        { x: 0, y: 500 },
        { x: 600, y: 600 },
        { x: 610, y: 600 },
      ]),
    ).toEqual(['water', 'edge', 'close', 'close']);
  });

  it('sets the scenario as one undoable edit, within the city format’s ranges (CITY-004)', () => {
    const s0 = open(blankDraft());
    expect(presetOf(s0.history.present)).toBe('normal');
    // the line limit takes the starting lines down with it
    const s1 = run(s0, { t: 'scenario', set: { maxLines: 2 } });
    expect(s1.history.present.maxLines).toBe(2);
    expect(s1.history.present.start.lines).toBe(2);
    expect(presetOf(s1.history.present)).toBe('custom');
    expect(run(s1, { t: 'undo' }).history.present).toBe(s0.history.present);
    // out of range, or no change at all: nothing happens
    for (const set of [
      { maxLines: 9 },
      { difficulty: 10 },
      { spacing: 10 },
      { tideStrength: -1 },
      { maxLines: 6 },
    ])
      expect(run(s0, { t: 'scenario', set })).toBe(s0);
    // undefined takes an optional setting away
    const tagged = run(s0, { t: 'scenario', set: { tagline: 'Hills', accent: 'highmere' } });
    expect(tagged.history.present).toMatchObject({ tagline: 'Hills', accent: 'highmere' });
    const plain = run(tagged, { t: 'scenario', set: { accent: undefined } }).history.present;
    expect('accent' in plain).toBe(false);
    expect(validateCity(plain).ok).toBe(true);
  });

  it('fills a preset’s values, and any change after shows Custom', () => {
    const hard = run(open(blankDraft()), { t: 'scenario', set: structuredClone(SCENARIO_PRESETS.hard) });
    expect(presetOf(hard.history.present)).toBe('hard');
    expect(validateCity(hard.history.present).ok).toBe(true);
    const more = run(hard, { t: 'scenario', set: { start: { ...hard.history.present.start, cars: 1 } } });
    expect(presetOf(more.history.present)).toBe('custom');
    for (const p of Object.values(SCENARIO_PRESETS))
      expect(validateCity({ ...blankDraft(), ...structuredClone(p) }).ok).toBe(true);
  });

  it('a wider spacing marks stations it leaves too close, rather than refusing', () => {
    const at = (x: number) => ({ t: 'station.add', pos: { x, y: 500 }, symbol: 'res' }) as const;
    const s0 = run(open(blankDraft()), at(600), at(680));
    expect(
      stationProblems(s0.history.present, [
        { x: 600, y: 500 },
        { x: 680, y: 500 },
      ]),
    ).toEqual([null, null]);
    const s1 = run(s0, { t: 'scenario', set: { spacing: 100 } });
    expect(s1.history.present.spacing).toBe(100);
    expect(
      stationProblems(s1.history.present, [
        { x: 600, y: 500 },
        { x: 680, y: 500 },
      ]),
    ).toEqual(['close', 'close']);
  });

  it('a new map has an id of its own from the start, and saving marks that draft clean (CITY-006)', () => {
    const a = blankDraft();
    expect(a.id).toMatch(/^map-[a-z0-9]+$/);
    expect(copyOf(a).id).not.toBe(a.id);
    const s0 = open(a);
    expect(s0.stored).toBe(false);
    const s1 = run(s0, { t: 'rename', name: 'Saltmarsh' });
    const s2 = run(s1, { t: 'saved', draft: s1.history.present });
    expect([dirty(s2), s2.stored]).toEqual([false, true]);
    // an edit made while the save was on its way stays unsaved
    const s3 = run(s1, { t: 'rename', name: 'Saltmarsh Low' }, { t: 'saved', draft: s1.history.present });
    expect(dirty(s3)).toBe(true);
  });
});
