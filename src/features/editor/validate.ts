// Is the draft a map that can be saved and played? (CITY-005) The city format's own checks, strict as for a shared
// map (MAP-001), then two of playability: homes, offices and shops all have a station, so passengers have somewhere
// to go, and a map that makes its stations as you play has room for the opening three on 50 seeds out of 50.
import { DISTRICT_NAMES } from '@/sim/names';
import { validateCity } from '@/sim/city';
import { placeFirstStations } from '@/sim/map';
import { rulesFor } from '@/sim/modes';
import type { CityConfig, Symbol } from '@/sim/types';
import { createWorld } from '@/sim/world';
import type { Selection } from './state';

export interface Problem {
  message: string;
  /** What to pick on the map to see it, when it's one thing. */
  pick?: Selection;
}

/** Seeds the opening has to fit on: a map is shared, so it has to work for whoever plays it. */
export const SMOKE_SEEDS = 50;
const COMMON: readonly Symbol[] = ['res', 'off', 'ret'];

/** "stations[3].pos" → Station 4, and the thing to pick. */
function subject(path: string): { name: string; pick?: Selection } {
  const m = /^(stations|water)\[(\d+)\]/.exec(path);
  if (m?.[1] === 'stations')
    return { name: `Station ${+m[2]! + 1}`, pick: { kind: 'stations', ids: [+m[2]!] } };
  if (m?.[1] === 'water') return { name: `Water area ${+m[2]! + 1}`, pick: { kind: 'water', index: +m[2]! } };
  return { name: path === 'name' ? 'The name' : path === 'tagline' ? 'The tagline' : path };
}

/** Everything that stops the draft being saved or played; none means it's ready. */
export function validateDraft(draft: CityConfig): Problem[] {
  const r = validateCity(draft, 'strict');
  if (!r.ok)
    return r.errors.map((e) => {
      const { name, pick } = subject(e.path);
      return { message: `${name} ${e.message}.`, ...(pick && { pick }) };
    });
  const stations = r.city.stations;
  if (stations) {
    const missing = COMMON.filter((k) => !stations.some((s) => s.symbol === k));
    return missing.map((k) => ({
      message: `No ${DISTRICT_NAMES[k].toLowerCase()} station. Passengers need homes, offices and shops to travel between.`,
    }));
  }
  const rules = rulesFor('classic');
  let failed = 0;
  for (let seed = 1; seed <= SMOKE_SEEDS; seed++) {
    try {
      placeFirstStations(createWorld(seed, r.city, rules));
    } catch {
      failed++;
    }
  }
  return failed
    ? [
        {
          message: `The first three stations don't fit on ${failed} of ${SMOKE_SEEDS} starts. Leave more dry land near the middle of the map.`,
        },
      ]
    : [];
}
