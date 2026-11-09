import { afterEach, expect, it, vi } from 'vitest';
import { challengeLink, readSeedLink, seedLink, share, shareText } from './result';

afterEach(() => vi.unstubAllGlobals());

it('reads like the spec', () => {
  expect(shareText('Verrow', 1842, '9 weeks 3 days')).toBe(
    'Linesmith · Verrow · 1,842 passengers · 9 weeks 3 days',
  );
  expect(shareText('Port Calla', 1, '0 days')).toBe('Linesmith · Port Calla · 1 passenger · 0 days');
});

it('a seed link reads back as the same city and seed', () => {
  const url = seedLink('port-calla', 4294967295, 'https://x.test/');
  expect(url).toBe('https://x.test/?city=port-calla&seed=4294967295');
  expect(readSeedLink(new URL(url).search)).toEqual({ city: 'port-calla', seed: 4294967295 });
  expect(readSeedLink('?city=verrow&seed=0')).toEqual({ city: 'verrow', seed: 0 });
});

it('turns away links that name no city or a seed that is no u32', () => {
  expect(readSeedLink('')).toBeNull();
  expect(readSeedLink('?seed=7')).toBeNull(); // the test builds' fixed seed, not a seed link
  for (const q of [
    '?city=atlantis&seed=1',
    '?city=toString&seed=1',
    '?city=verrow',
    '?city=verrow&seed=',
    '?city=verrow&seed=-1',
    '?city=verrow&seed=1.5',
    '?city=verrow&seed=1e3',
    '?city=verrow&seed=4294967296',
    '?city=verrow&seed=99999999999',
  ])
    expect(readSeedLink(q), q).toBe('invalid');
});

it('uses the share sheet, falls back to the clipboard, and says when neither works', async () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { share: async () => {}, clipboard: { writeText } });
  expect(await share('t', 'u')).toBe('shared');

  const abort = Object.assign(new Error('closed'), { name: 'AbortError' });
  vi.stubGlobal('navigator', { share: async () => Promise.reject(abort), clipboard: { writeText } });
  expect(await share('t', 'u')).toBe('cancelled');

  const denied = Object.assign(new Error('no'), { name: 'NotAllowedError' });
  vi.stubGlobal('navigator', { share: async () => Promise.reject(denied), clipboard: { writeText } });
  expect(await share('t', 'u')).toBe('copied');
  expect(writeText).toHaveBeenLastCalledWith('t\nu');

  vi.stubGlobal('navigator', { clipboard: { writeText: async () => Promise.reject(new Error('no')) } });
  expect(await share('t', 'u')).toBe('failed');
});

it('a challenge link names its day or week, and opens only a real one (DAILY-003)', () => {
  const url = challengeLink('daily', '2026-12-08', 'https://example.test/');
  expect(url).toBe('https://example.test/?daily=2026-12-08');
  expect(readSeedLink(new URL(url).search)).toEqual({ challenge: 'daily', key: '2026-12-08' });
  expect(readSeedLink('?weekly=2026-W50')).toEqual({ challenge: 'weekly', key: '2026-W50' });
  for (const q of ['?daily=2026-02-30', '?daily=', '?weekly=2027-W53'])
    expect(readSeedLink(q)).toBe('invalid');
});
