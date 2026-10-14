import { expect, test } from 'vitest';
import { passengerInterval, stationInterval, TICK_HZ } from '@/content/balance';
import { validateCity } from './city';
import { NEVER, TICKS_PER_WEEK } from './clock';
import { passengerSeconds } from './passengers';
import { fixtureCity, makeWorld, run } from './testing';

// PROG-002: a city's difficulty scales both curves; demandScale scales passengers only.
test('difficulty divides both intervals; demandScale divides only the passenger one', () => {
  const w = makeWorld({ city: { ...fixtureCity(), difficulty: 2 }, rules: { demandScale: 0.5 } });
  w.tick = 3 * TICKS_PER_WEEK; // week 4
  expect(passengerSeconds(w)).toBeCloseTo(passengerInterval(4) / (2 * 0.5));
  const gaps: number[] = [];
  const v = makeWorld({
    spawn: true,
    city: { ...fixtureCity(), difficulty: 2 },
    rules: { upgrades: 'none' },
  });
  for (let i = 0; i < 200 && gaps.length < 40; i++) {
    const before = v.nextStationTick;
    run(v, Math.max(1, before - v.tick + 1));
    if (v.nextStationTick !== before && before !== NEVER) gaps.push((v.nextStationTick - before) / TICK_HZ);
  }
  const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  expect(mean).toBeGreaterThan(stationInterval(1) / 2 - 3);
  expect(mean).toBeLessThan(stationInterval(1) / 2 + 1);
});

test('a city file may set difficulty within 0.25–4; anything else is rejected', () => {
  expect(validateCity({ ...fixtureCity(), difficulty: 1.5 })).toMatchObject({
    ok: true,
    city: { difficulty: 1.5 },
  });
  expect(validateCity(fixtureCity())).toMatchObject({ ok: true });
  expect('difficulty' in (validateCity(fixtureCity()) as { city: object }).city).toBe(false);
  for (const bad of [0, -1, 10, 'hard', Number.NaN])
    expect(validateCity({ ...fixtureCity(), difficulty: bad }).ok).toBe(false);
});
