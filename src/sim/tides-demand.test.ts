// Directional demand (TIDES-002): measured over many simulated days, each district sends and draws passengers in the
// proportions its tide table gives; with tides off, a whole game is the MVP's to the bit.
import { describe, expect, test } from 'vitest';
import { DEFAULT_TIDES } from '@/content/balance';
import { CITIES } from '@/content/cities';
import { playUntil } from './bot';
import { TICKS_PER_WEEK } from './clock';
import { hashWorld } from './hash';
import { rulesFor } from './modes';
import { nextPassengerTick, pickDestination } from './passengers';
import { makeWorld } from './testing';
import { tideRow } from './tides';
import type { Symbol, TideFactors, TideRow } from './types';
import { createWorld } from './world';

const ROWS: TideRow[] = ['dawn', 'am', 'mid', 'pm', 'night', 'weekend'];
const factor = (f: TideFactors, s: Symbol) => f.by?.[s] ?? f.others ?? 1;

describe('spawns follow the table', () => {
  // How many ticks of a week each row covers
  const exposure = Object.fromEntries(ROWS.map((r) => [r, 0])) as Record<TideRow, number>;
  for (let t = 0; t < TICKS_PER_WEEK; t++) exposure[tideRow(t)]++;

  for (const s of ['res', 'off', 'ret'] as const)
    test(`${s}: passengers per tick in each part of the day, against midday, within 10 %`, () => {
      const w = makeWorld({ rules: { tides: true } });
      const from = 30 * TICKS_PER_WEEK; // past the curve's floor: one every 2.2 s or so before the tides
      const weeks = 200;
      const count = Object.fromEntries(ROWS.map((r) => [r, 0])) as Record<TideRow, number>;
      w.tick = from;
      for (let t = nextPassengerTick(w, s); t < from + weeks * TICKS_PER_WEEK; t = nextPassengerTick(w, s)) {
        w.tick = t;
        count[tideRow(t)]++;
      }
      const rate = (r: TideRow) => count[r] / exposure[r];
      for (const r of ROWS) {
        const want = factor(DEFAULT_TIDES.spawn[r], s) / factor(DEFAULT_TIDES.spawn.mid, s);
        expect(rate(r) / rate('mid'), r).toBeGreaterThan(want * 0.9);
        expect(rate(r) / rate('mid'), r).toBeLessThan(want * 1.1);
      }
    });
});

test('destinations shift with the day as the table says', () => {
  const w = makeWorld({
    rules: { tides: true },
    stations: [
      ['res', 0, 0],
      ['off', 100, 0],
      ['ret', 200, 0],
    ],
  });
  const at: Record<TideRow, number> = {
    dawn: 0,
    am: 100,
    mid: 300,
    pm: 400,
    night: 500,
    weekend: 5 * 600 + 300,
  };
  const N = 20_000;
  for (const r of ROWS) {
    expect(tideRow(at[r])).toBe(r);
    const n = { res: 0, off: 0, ret: 0 } as Record<Symbol, number>;
    for (let i = 0; i < N; i++) n[pickDestination(w, 'hos', at[r])!]++; // from a hospital: all three are open
    const f = DEFAULT_TIDES.dest[r];
    const total = factor(f, 'res') + factor(f, 'off') + factor(f, 'ret');
    for (const s of ['res', 'off', 'ret'] as const)
      expect(Math.abs(n[s] / N - factor(f, s) / total), `${r} ${s}`).toBeLessThan(0.015);
  }
});

test('with tides off a game is the MVP’s: the hash from before tides moved demand', () => {
  // Pinned on the build before TIDES-002, when the hooks were neutral: seed 7, the bot's six weeks.
  const MVP: Record<string, string> = { verrow: '6ef5c736aa730507', 'port-calla': '8475256da5c4f43d' };
  for (const [id, hash] of Object.entries(MVP)) {
    const off = createWorld(7, CITIES[id]!, rulesFor('classic', { tides: false, gameOver: false }));
    playUntil(off, 6 * TICKS_PER_WEEK);
    expect(hashWorld(off), id).toBe(hash);
    const on = createWorld(7, CITIES[id]!, rulesFor('classic', { tides: true, gameOver: false }));
    playUntil(on, 6 * TICKS_PER_WEEK);
    expect(hashWorld(on), id).not.toBe(hash);
  }
});
