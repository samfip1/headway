// Seeded random streams (tech spec §7.1): sfc32 on a plain RngState stored in the world.
// 32-bit integer operations only, so every JS engine produces the same sequence.
// Each helper draws exactly one number, so the number of draws per event never depends on player state (D-02).
import type { RngState } from './types';

/** Next raw 32-bit output (0 … 2³²−1). Mutates `s` in place. */
export function u32(s: RngState): number {
  const t = (((s.a + s.b) | 0) + s.d) | 0;
  s.d = (s.d + 1) | 0;
  s.a = s.b ^ (s.b >>> 9);
  s.b = (s.c + (s.c << 3)) | 0;
  s.c = (((s.c << 21) | (s.c >>> 11)) + t) | 0;
  return t >>> 0;
}

/** Uniform in [0, 1). */
export function float(s: RngState): number {
  return u32(s) / 4294967296;
}

/** Integer in [lo, hi], inclusive. Integer maths only; modulo bias ≤ (hi−lo+1)/2³², negligible at game sizes. */
export function int(s: RngState, lo: number, hi: number): number {
  return lo + (u32(s) % (hi - lo + 1));
}

export function pick<T>(s: RngState, arr: readonly T[]): T {
  if (arr.length === 0) throw new Error('rng.pick: empty array');
  return arr[int(s, 0, arr.length - 1)] as T;
}

/** A key chosen with probability proportional to its weight, e.g. weighted(s, { res: 0.55, off: 0.25, ret: 0.2 }). */
export function weighted<K extends string>(s: RngState, weights: Readonly<Record<K, number>>): K {
  let total = 0;
  for (const k in weights) total += weights[k];
  if (!(total > 0)) throw new Error('rng.weighted: weights must sum to > 0');
  let r = float(s) * total;
  let last: K | undefined;
  for (const k in weights) {
    if (weights[k] <= 0) continue;
    r -= weights[k];
    if (r < 0) return k;
    last = k;
  }
  return last as K; // only reached through rounding at the very top of the range
}

/** base ± pct·base, uniform. jitter(s, 10, 0.2) is in [8, 12). */
export function jitter(s: RngState, base: number, pct: number): number {
  return base * (1 + (float(s) * 2 - 1) * pct);
}

/** Independent map, demand and offers streams from one master seed (any number; reduced to u32). */
export function seedStreams(seed: number): { map: RngState; demand: RngState; offers: RngState } {
  let x = seed >>> 0;
  const next = () => {
    // splitmix32
    x = (x + 0x9e3779b9) | 0;
    let z = x;
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
    return (z ^ (z >>> 15)) | 0;
  };
  const stream = (): RngState => ({ a: next(), b: next(), c: next(), d: next() });
  return { map: stream(), demand: stream(), offers: stream() };
}

/** 32-bit FNV-1a over UTF-16 code units (identical to byte-wise FNV-1a for ASCII). Used for daily seeds. */
export function hashString(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193);
  return h >>> 0;
}
