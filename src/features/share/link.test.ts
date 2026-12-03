import { describe, expect, test } from 'vitest';
import { CITIES } from '@/content/cities';
import { copyOf } from '@/features/editor/state';
import { customRules } from '@/sim/modes';
import { decodeShare, encodeShare, MAX_JSON_BYTES, PREFIX } from './link';

const MAP = copyOf(CITIES['port-calla']!);
const SHARED = { config: MAP, rules: customRules(MAP), seed: 4_000_000_000 };

/** A hash holding `json` as it is, deflated as a real link would be. */
async function hashOf(json: string): Promise<string> {
  const s = new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const b = new Uint8Array(await new Response(s).arrayBuffer());
  const b64 = btoa(Array.from(b, (x) => String.fromCharCode(x)).join(''));
  return PREFIX + b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const errorOf = async (hash: string) => {
  const d = await decodeShare(hash);
  return d.ok ? null : d.error;
};

test('a link holds the map, its rules and seed exactly, in a few KB', async () => {
  const hash = (await encodeShare(SHARED))!;
  expect(hash).toMatch(/^#\/c\/[A-Za-z0-9_-]+$/);
  expect(hash.length).toBeLessThan(6000);
  expect(await decodeShare(hash)).toEqual({ ok: true, map: SHARED });
  const { seed: _, ...noSeed } = SHARED;
  expect(await decodeShare((await encodeShare(noSeed))!)).toEqual({ ok: true, map: noSeed });
});

test('a map too big for a link gives none, for the file instead', async () => {
  // Water that doesn't compress: 64 lakes of 512 scattered corners
  let r = 1;
  const rand = () => ((r = (r * 48271) % 2147483647) / 2147483647) * 900 + 50;
  const water = Array.from({ length: 64 }, () =>
    Array.from({ length: 512 }, () => ({ x: rand(), y: rand() })),
  );
  expect(await encodeShare({ ...SHARED, config: { ...MAP, water } })).toBeNull();
});

describe('hostile and broken links are refused, never thrown', () => {
  test('a decompression bomb stops at 512 KB', async () => {
    const bomb = await hashOf(`{"v":1,"config":"${' '.repeat(MAX_JSON_BYTES * 8)}"}`);
    expect(bomb.length).toBeLessThan(8000); // 4 MB of spaces is a link of a normal length
    expect(await errorOf(bomb)).toBe('It may have been cut short when it was copied.');
  });

  test('tampered links', async () => {
    const hash = (await encodeShare(SHARED))!;
    const cut = 'It may have been cut short when it was copied.';
    expect(await errorOf(hash.slice(0, -40))).toBe(cut); // cut short
    expect(await errorOf(hash.slice(0, 200) + 'A' + hash.slice(201))).toBe(cut); // a changed byte
    expect(await errorOf(`${hash}!`)).toBe(cut);
    expect(await errorOf('#/c/')).toBe(cut);
    expect(await errorOf(`#/c/${'A'.repeat(30_000)}`)).toBe(cut); // over the cap before decoding
    expect(await errorOf(await hashOf('not json'))).toBe(cut);
    expect(await errorOf(await hashOf('[]'))).toBe(cut);
    const json = (x: object) => hashOf(JSON.stringify({ v: 1, config: MAP, rules: SHARED.rules, ...x }));
    expect(await errorOf(await json({ v: 2 }))).toBe('It was made by a newer version of the game.');
    expect(await errorOf(await json({ extra: '<script>' }))).toBe(cut);
    expect(await errorOf(await json({ seed: -1 }))).toBe(cut);
    expect(await errorOf(await json({ seed: 2 ** 32 }))).toBe(cut);
    expect(await errorOf(await json({ rules: { ...SHARED.rules, gameOver: 'yes' } }))).toBe(cut);
    expect(await errorOf(await json({ rules: { ...SHARED.rules, evil: true } }))).toBe(cut);
    expect(await errorOf(await json({ config: { ...MAP, maxLines: 99 } }))).toBe(
      "The map in it can't be played: maxLines must be between 1 and 7.",
    );
    expect(await errorOf(await json({ config: { ...MAP, onload: 'alert(1)' } }))).toBe(
      "The map in it can't be played: onload unknown key.",
    );
  });

  test('a __proto__ key pollutes nothing', async () => {
    const hash = await hashOf(`{"v":1,"__proto__":{"polluted":true},"config":{},"rules":{}}`);
    expect(await errorOf(hash)).not.toBeNull();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
