import { describe, expect, test } from 'vitest';
import { CITIES } from '@/content/cities';
import { decodeMap, encodeMap, idFor, MAX_BYTES, readMap } from './io';
import { copyOf } from './state';

const MAP = copyOf(CITIES.verrow!);
const text = encodeMap(MAP);
const errorsOf = (d: ReturnType<typeof decodeMap>) => (d.ok ? [] : d.errors);
const edit = (
  change: (f: { v: unknown; config: Record<string, unknown> } & Record<string, unknown>) => void,
) => {
  const f = JSON.parse(text) as Parameters<typeof change>[0];
  change(f);
  return decodeMap(JSON.stringify(f));
};

test('a file is pretty-printed JSON with its version, and reads back as the same map', () => {
  expect(text).toMatch(/^\{\n {2}"v": 1,\n {2}"config": \{\n/);
  expect(decodeMap(text)).toEqual({ ok: true, config: MAP });
});

test('a city copied with its unlock comes in without it', () => {
  const d = decodeMap(encodeMap({ ...MAP, unlock: { kind: 'deliver', n: 500 } }));
  expect(d).toEqual({ ok: true, config: MAP });
});

test('over 256 KB is refused before it is read', async () => {
  const big = new Blob([text, ' '.repeat(MAX_BYTES)]);
  expect(await readMap(big)).toEqual({ ok: false, errors: ['It is over 256 KB.'] });
  expect(errorsOf(decodeMap(text + ' '.repeat(MAX_BYTES)))).toEqual(['It is over 256 KB.']);
  expect(await readMap(new Blob([text]))).toEqual({ ok: true, config: MAP });
});

describe('malformed and hostile files are refused with reasons', () => {
  test.each([
    ['not JSON', '{"v":1,', "It isn't a map file."],
    ['JSON but not an object', '[1,2]', "It isn't a map file."],
    ['null', 'null', "It isn't a map file."],
    ['no map in it', '{"v":1}', "It isn't a map file."],
    ['a replay', '{"v":1,"seed":3,"log":[]}', "It isn't a map file."],
    ['a newer version', JSON.stringify({ v: 2, config: MAP }), 'It was made by a newer version of the game.'],
    ['no version', JSON.stringify({ config: MAP }), "It isn't a map file."],
    ['a map that is a string', '{"v":1,"config":"verrow"}', "It isn't a map file."],
    ['half a map', '{"v":1,"config":{"name":"Saltmarsh","maxLines":5}}', "It isn't a map file."],
  ])('%s', (_, file, why) => expect(errorsOf(decodeMap(file))).toEqual([why]));

  test('fields the format has no place for', () => {
    expect(errorsOf(edit((f) => (f.extra = 1)))).toEqual(["It has fields a map file doesn't: extra."]);
    expect(errorsOf(edit((f) => (f.config.script = '<img onerror=alert(1)>')))).toEqual([
      'script unknown key.',
    ]);
  });

  test('a __proto__ key pollutes nothing', () => {
    const d = decodeMap(text.replace('"config": {', '"config": {"__proto__": {"polluted": true},'));
    expect(d.ok).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  test('a map the editor would not save', () => {
    expect(errorsOf(edit((f) => (f.config.maxLines = 99)))).toEqual(['maxLines must be between 1 and 7.']);
    expect(errorsOf(edit((f) => (f.config.name = '')))).toEqual(['The name must be 1–40 characters.']);
    // Every station an office: nowhere for passengers to start from
    const offices = edit((f) => {
      f.config.stations = [
        { pos: { x: 900, y: 400 }, symbol: 'off', week: 1 },
        { pos: { x: 1100, y: 600 }, symbol: 'off', week: 1 },
        { pos: { x: 1300, y: 400 }, symbol: 'off', week: 1 },
      ];
    });
    expect(errorsOf(offices).join()).toMatch(/^No residential station/);
  });

  test('nothing throws, whatever the file holds', () => {
    for (const t of ['', '"', '{}', '{"v":1,"config":{}}', '{"v":1,"config":[]}', '\u0000', '1e999'])
      expect(() => decodeMap(t)).not.toThrow();
  });
});

test('an imported map keeps its id unless a city or a map in the library has it', () => {
  const fresh = () => 'map-new';
  expect(idFor(MAP, false, fresh)).toBe(MAP.id);
  expect(idFor(MAP, true, fresh)).toBe('map-new');
  expect(idFor({ ...MAP, id: 'verrow' }, false, fresh)).toBe('map-new'); // can't stand in for Verrow
});
