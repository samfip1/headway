import { RIDERSHIP_OFFERS } from '@/content/balance';
import { seedStreams } from './rng';
import type { CityConfig, ModeRules, World } from './types';

/** An empty world at tick 0. Stations arrive later (MAP-003); the inventory comes from the city. */
export function createWorld(seed: number, city: CityConfig, rules: ModeRules): World {
  const start = { ...city.start, crossings: rules.startCrossings ?? city.start.crossings };
  return {
    v: 1,
    seed,
    cityId: city.id,
    city: structuredClone(city),
    rules: { ...rules },
    tick: 0,
    status: 'running',
    rng: seedStreams(seed),
    stations: [],
    lines: [],
    trains: [],
    inv: { ...start, owned: { ...start } },
    offer: null,
    nextStationTick: 0,
    netVersion: 0,
    nextId: 1,
    stats: { delivered: 0, spawned: 0, lost: 0, transfers: 0, stations: {}, lines: {}, weekly: [] },
    over: null,
    ...(rules.objective?.kind === 'calmInterchanges' && { calm: 0 }),
    ...(rules.upgrades === 'ridership' && {
      ridership: { next: RIDERSHIP_OFFERS.first, gap: RIDERSHIP_OFFERS.first },
    }),
  };
}
