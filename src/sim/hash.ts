// World fingerprints and copies (CORE-004): `hashWorld` walks the world in a canonical order and hashes it with
// FNV-1a 64, so tests, replays and saves can compare states cheaply; `cloneWorld` is a deep copy.
//
// Canonical form: object keys in sorted order (insertion order never matters, and a field added later is hashed
// without anyone remembering to list it), keys holding `undefined` skipped like absent ones, and every number
// rounded to 1e-6 and fed as an exact integer in 16-bit pieces (integer maths only, so every engine agrees).
// `city` is left out: it is a fixed copy of the content file named by `cityId`, which is hashed.
import type { World } from './types';

/** FNV-1a 64 over UTF-16 code units, kept as two 32-bit halves (the prime is 2^40 + 435). */
class Fnv64 {
  hi = 0xcbf29ce4;
  lo = 0x84222325;

  /** One step: xor in a unit (a UTF-16 code unit or a 16-bit piece of a number), then multiply by the prime. */
  unit(u: number): void {
    const lo = (this.lo ^ u) >>> 0;
    // (hi·2^32 + lo) × (2^40 + 435) mod 2^64. Every product stays below 2^53, so it is exact.
    const t = lo * 435;
    const tLo = t >>> 0;
    this.hi = (this.hi * 435 + (t - tLo) / 4294967296 + ((lo << 8) >>> 0)) >>> 0;
    this.lo = tLo;
  }

  str(s: string): void {
    let { hi, lo } = this; // `unit` inlined on locals: this loop is most of the work
    for (let i = 0; i < s.length; i++) {
      lo = (lo ^ s.charCodeAt(i)) >>> 0;
      const t = lo * 435;
      const tLo = t >>> 0;
      hi = (hi * 435 + (t - tLo) / 4294967296 + ((lo << 8) >>> 0)) >>> 0;
      lo = tLo;
    }
    this.hi = hi;
    this.lo = lo;
  }

  /** A number rounded to 1e-6: a tag, then |n| below 2^53 as four 16-bit pieces. */
  num(v: number): void {
    const n = Math.round(v * 1e6);
    const a = n < 0 ? -n : n;
    const lo = a % 4294967296;
    const hi = (a - lo) / 4294967296;
    this.unit(n < 0 ? 0x2d : 0x23); // '-' or '#'
    this.unit(lo & 0xffff);
    this.unit(lo >>> 16);
    this.unit(hi & 0xffff);
    this.unit(hi >>> 16);
  }

  hex(): string {
    return this.hi.toString(16).padStart(8, '0') + this.lo.toString(16).padStart(8, '0');
  }
}

// Sorted keys for the last object seen at each depth. Objects of one shape tend to come in runs (a queue of
// passengers), so most objects reuse the sort instead of redoing it.
const lastKeys: string[][] = [];
const lastSorted: string[][] = [];

function sortedKeys(o: object, depth: number): string[] {
  const keys = Object.keys(o);
  const prev = lastKeys[depth];
  if (prev && prev.length === keys.length && prev.every((k, i) => k === keys[i])) return lastSorted[depth]!;
  lastKeys[depth] = keys;
  return (lastSorted[depth] = [...keys].sort());
}

function walk(h: Fnv64, v: unknown, depth: number): void {
  switch (typeof v) {
    case 'number':
      h.num(v);
      return;
    case 'string':
      h.str(`$${v.length}:${v}`);
      return;
    case 'boolean':
      h.str(v ? 'T' : 'F');
      return;
    case 'object':
      if (v === null) {
        h.str('N');
      } else if (Array.isArray(v)) {
        h.str('[');
        for (const x of v) walk(h, x, depth + 1);
        h.str(']');
      } else {
        const o = v as Record<string, unknown>;
        h.str('{');
        for (const k of sortedKeys(o, depth)) {
          if (o[k] === undefined) continue;
          h.str(k);
          h.unit(0x3d); // '='
          walk(h, o[k], depth + 1);
        }
        h.str('}');
      }
      return;
    default:
      throw new Error(`hashWorld: can't hash a ${typeof v}`);
  }
}

/** A 16-hex-digit fingerprint of everything that changes during play. Equal worlds give equal hashes. */
export function hashWorld(w: Readonly<World>): string {
  const h = new Fnv64();
  walk(h, { ...w, city: undefined }, 0);
  return h.hex();
}

/** A deep copy that shares nothing with the original. */
export const cloneWorld = (w: Readonly<World>): World => structuredClone(w) as World;

/** FNV-1a 64 of a string, for tests and other fingerprints. */
export function fnv1a64(s: string): string {
  const h = new Fnv64();
  h.str(s);
  return h.hex();
}
