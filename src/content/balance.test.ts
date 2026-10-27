import { expect, test } from 'vitest';
import { PASSENGER_INTERVAL, passengerInterval, STATION_INTERVAL, stationInterval } from './balance';
// oxlint-disable-next-line import/default -- Vite's ?raw import: the file's text, which the rule cannot see
import source from './balance.ts?raw';

const WEEKS = Array.from({ length: 80 }, (_, i) => i + 1);

test('the curves never rise, never go below their floors, and reach them', () => {
  for (const curve of [stationInterval, passengerInterval]) {
    for (const w of WEEKS.slice(1)) expect(curve(w)).toBeLessThanOrEqual(curve(w - 1));
  }
  for (const w of WEEKS) {
    expect(stationInterval(w)).toBeGreaterThanOrEqual(STATION_INTERVAL.min);
    expect(passengerInterval(w)).toBeGreaterThanOrEqual(PASSENGER_INTERVAL.min);
  }
  expect(stationInterval(80)).toBe(STATION_INTERVAL.min);
  expect(passengerInterval(80)).toBe(PASSENGER_INTERVAL.min);
});

test('the passenger table matches base · decay^week within 1e-12', () => {
  for (const w of WEEKS) {
    const exact = Math.max(
      PASSENGER_INTERVAL.min,
      PASSENGER_INTERVAL.base * Math.pow(PASSENGER_INTERVAL.decay, w),
    );
    expect(Math.abs(passengerInterval(w) - exact)).toBeLessThan(1e-12);
  }
});

// The week-by-week values written in balance.ts are what the code computes, so the docs cannot drift.
test('the documented weeks 1–15 match the curves', () => {
  const rows = WEEKS.slice(0, 15).map((w) => ({
    week: w,
    station: stationInterval(w),
    passenger: passengerInterval(w),
  }));
  console.table(rows); // for review when tuning (PROG-002)
  const line = (fn: (w: number) => number, digits: number) =>
    rows.map(({ week }) => fn(week).toFixed(digits)).join(' ');
  expect(source).toContain(line(stationInterval, 1));
  expect(source).toContain(line(passengerInterval, 2));
});
