import { describe, expect, it } from 'vitest';
import { begin, commit, redo, undo, UNDO_DEPTH } from './history';

describe('editor history', () => {
  it('undoes and redoes edits in order', () => {
    let h = commit(commit(begin('a'), 'b'), 'c');
    h = undo(h);
    expect(h.present).toBe('b');
    h = undo(h);
    expect(h.present).toBe('a');
    expect(undo(h)).toBe(h); // nothing further back
    h = redo(h);
    expect(h.present).toBe('b');
    h = redo(h);
    expect(h.present).toBe('c');
    expect(redo(h)).toBe(h); // nothing further on
  });

  it('cuts the redo branch on a new edit after an undo', () => {
    const h = commit(undo(commit(commit(begin('a'), 'b'), 'c')), 'x');
    expect(h).toEqual({ past: ['a', 'b'], present: 'x', future: [] });
    expect(redo(h)).toBe(h);
  });

  it('ignores an edit that changes nothing', () => {
    const h = commit(begin('a'), 'b');
    expect(commit(h, 'b')).toBe(h);
  });

  it(`keeps the last ${UNDO_DEPTH} edits`, () => {
    let h = begin(0);
    for (let i = 1; i <= UNDO_DEPTH + 20; i++) h = commit(h, i);
    expect(h.past).toHaveLength(UNDO_DEPTH);
    for (let i = 0; i < UNDO_DEPTH + 20; i++) h = undo(h);
    expect(h.present).toBe(20); // the 20 oldest are gone
  });
});
