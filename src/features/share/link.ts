// Map links (CITY-008, tech spec §11): a whole map, its rules and maybe a seed in the address itself,
// `#/c/<base64url(deflate-raw(JSON))>`, so a link needs no server. Opening one is untrusted input: the text is capped
// before and after inflating (a small link can inflate to gigabytes), parsed inside try/catch and checked as strictly
// as a map file.
import { mapFrom } from '@/features/editor/io';
import { rulesErrors } from '@/sim/modes';
import type { CityConfig, ModeRules } from '@/sim/types';

export interface SharedMap {
  config: CityConfig;
  rules: ModeRules;
  /** Present: the game opens on the sharer's seed, so the same stations come in the same order. */
  seed?: number;
}

export const PREFIX = '#/c/';
/** A longer link is cut short by chat apps and address bars: past it, the map goes as a file (CITY-007). */
export const MAX_LINK_BYTES = 16 * 1024;
/** Inflating stops here: a real map is about 20 KB of JSON. */
export const MAX_JSON_BYTES = 512 * 1024;

export type Opened = { ok: true; map: SharedMap } | { ok: false; error: string };
const fail = (error: string): Opened => ({ ok: false, error });

const toBase64url = (b: Uint8Array): string => {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromBase64url = (s: string): Uint8Array =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

const pipe = (bytes: BlobPart, through: CompressionStream | DecompressionStream) =>
  new Blob([bytes]).stream().pipeThrough(through);

/** The link's hash (`#/c/…`), or null when it would be over 16 KB. */
export async function encodeShare({ config, rules, seed }: SharedMap): Promise<string | null> {
  const json = JSON.stringify({ v: 1, config, rules, ...(seed !== undefined && { seed }) });
  const bytes = new Uint8Array(
    await new Response(pipe(json, new CompressionStream('deflate-raw'))).arrayBuffer(),
  );
  return bytes.length > MAX_LINK_BYTES ? null : PREFIX + toBase64url(bytes);
}

/** Inflated UTF-8, or null when it's past `cap` or isn't deflate or text. Stops reading at the cap. */
async function inflate(bytes: Uint8Array, cap: number): Promise<string | null> {
  const reader = pipe(bytes as BlobPart, new DecompressionStream('deflate-raw')).getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.length;
      if (n > cap) {
        void reader.cancel().catch(() => {});
        return null;
      }
      parts.push(value);
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(
      await new Blob(parts as BlobPart[]).arrayBuffer(),
    );
  } catch {
    return null; // corrupt or cut short
  }
}

const BROKEN = 'It may have been cut short when it was copied.';

/** The map a link's hash holds, or why it can't be opened. Never throws. */
export async function decodeShare(hash: string): Promise<Opened> {
  if (!hash.startsWith(PREFIX)) return fail(BROKEN);
  const body = hash.slice(PREFIX.length);
  // base64 is 4 characters for 3 bytes: anything longer is over the cap before it's decoded
  if (body.length > Math.ceil((MAX_LINK_BYTES * 4) / 3) || !/^[A-Za-z0-9_-]+$/.test(body))
    return fail(BROKEN);
  let bytes: Uint8Array;
  try {
    bytes = fromBase64url(body);
  } catch {
    return fail(BROKEN);
  }
  const text = await inflate(bytes, MAX_JSON_BYTES);
  if (text === null) return fail(BROKEN);
  let x: unknown;
  try {
    x = JSON.parse(text);
  } catch {
    return fail(BROKEN);
  }
  const d = x as Partial<Record<string, unknown>> | null;
  if (typeof d !== 'object' || d === null || Array.isArray(d)) return fail(BROKEN);
  if (d.v !== 1)
    return fail(
      Number.isSafeInteger(d.v) && (d.v as number) > 1
        ? 'It was made by a newer version of the game.'
        : BROKEN,
    );
  if (Object.keys(d).some((k) => !['v', 'config', 'rules', 'seed'].includes(k))) return fail(BROKEN);
  const map = mapFrom(d.config);
  if (!map) return fail(BROKEN);
  if (!map.ok) return fail(`The map in it can't be played: ${map.errors[0]}`);
  if (rulesErrors(d.rules).length) return fail(BROKEN);
  const seed = d.seed;
  if (
    seed !== undefined &&
    !(Number.isSafeInteger(seed) && (seed as number) >= 0 && (seed as number) <= 0xffffffff)
  )
    return fail(BROKEN);
  return {
    ok: true,
    map: {
      config: map.config,
      rules: d.rules as ModeRules,
      ...(seed !== undefined && { seed: seed as number }),
    },
  };
}

/** The whole link: `<this page>#/c/…`. */
export const shareUrl = (hash: string, base = location.origin + location.pathname): string => base + hash;

/** A link's map on its way to the game screen (`{shared: 1}`): in memory only, as a playtest's draft is. */
export const toPlay: { map: SharedMap | null } = { map: null };
