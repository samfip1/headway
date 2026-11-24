// What the game says aloud (A11Y-004): the events a player who can't see the map needs to hear, in words, with how
// much each matters (ui/Announcer). Everything else they can ask for in the network summary.
import { OFFER_AMOUNTS } from '@/content/balance';
import { LINE_NAMES } from '@/render/line-styles';
import { stationName } from '@/sim/names';
import { OFFER_RESOURCE } from '@/sim/progression';
import type { CityConfig, Id, RejectReason, SimEvent, World } from '@/sim/types';
import type { Rank } from '@/ui/Announcer';
import { headlineOf } from '../GameOver';
import { itemsFor } from './HUD/Dock';

export function spoken(
  e: SimEvent,
  w: Readonly<World>,
  skin: CityConfig['crossingSkin'],
  why: (reason: RejectReason) => string,
): [string, Rank] | null {
  const name = (id: Id) => {
    const s = w.stations.find((x) => x.id === id);
    return s ? stationName(w.seed, s) : 'A station';
  };
  switch (e.e) {
    case 'crowdWarn':
      return [`${name(e.station)} is crowding: ${Math.round(e.level * 100)} %`, e.level >= 0.8 ? 1 : 0];
    case 'weekEnded':
      return [`Week ${e.week} complete. Choose an upgrade.`, 0];
    case 'offerEarned':
      return [`${e.delivered.toLocaleString()} delivered. Choose an upgrade.`, 0];
    case 'upgradeApplied': {
      if (e.kind === 'line') {
        const slot = w.inv.owned.lines - 1;
        return [`Line ${slot + 1}, ${LINE_NAMES[slot]}, added`, 0];
      }
      const n = OFFER_AMOUNTS[e.kind];
      const item = itemsFor(skin).find((i) => i.kind === OFFER_RESOURCE[e.kind])!;
      return [`${n === 1 ? item.one : `${n} ${item.name.toLowerCase()}`} added`, 0];
    }
    case 'rejected':
      return [why(e.reason), 1];
    case 'gameOver':
      return [`${headlineOf(w)} ${w.stats.delivered.toLocaleString()} delivered.`, 2];
    default:
      return null;
  }
}
