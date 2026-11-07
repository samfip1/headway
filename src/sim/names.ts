// Station names (UI-015): made up from syllable tables, from the run's seed and the station's id, so a station keeps
// its name through saves and replays without the world storing it. Its own stream, so naming draws nothing from the
// game's. Landmarks are named for what they are ("Ashford Hospital"); the rest get a street word ("Elm Road").
import { hashString, pick, seedStreams } from './rng';
import type { Id, Symbol } from './types';

/** What each district symbol stands for, in the player's words. */
export const DISTRICT_NAMES: Record<Symbol, string> = {
  res: 'Residential',
  off: 'Office',
  ret: 'Retail',
  hos: 'Hospital',
  uni: 'University',
  sta: 'Stadium',
  air: 'Airport',
  prk: 'Park',
  hbr: 'Harbour',
};

// Three empty tails in fifteen: about one place in five is a bare head ("Elm Road").
const HEADS =
  'Ash Bram Cal Dun Elm Fen Gild Har Ives Kel Lark Mor Nor Oak Pell Quill Ros Sel Thorn Ulver Wick Yarn'.split(
    ' ',
  );
const TAILS = '|||bury|by|den|field|ford|ham|hurst|ley|mere|ton|well|wood'.split('|');
const STREETS = 'Street Road Square Lane Cross Hill Green Row Yard Market Gate'.split(' ');
const COMMON: ReadonlySet<Symbol> = new Set(['res', 'off', 'ret']);

export function stationName(seed: number, station: { id: Id; symbol: Symbol }): string {
  const r = seedStreams(hashString(`${seed}/${station.id}`)).map;
  const place = pick(r, HEADS) + pick(r, TAILS);
  return `${place} ${COMMON.has(station.symbol) ? pick(r, STREETS) : DISTRICT_NAMES[station.symbol]}`;
}
