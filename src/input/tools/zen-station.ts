// Zen's station tool (MODE-002). Add: a tap on the map puts a station of the chosen symbol there. Move: a drag from a
// station carries it, with the drop halo saying whether it can stand there. Remove: a tap on a station takes its
// interchange back if it has one, or else the station. Off, or a press it doesn't want, goes on to the other tools.
import { STATION_CAP } from '@/content/balance';
import type { View } from '@/render/renderer';
import { stationInUse } from '@/sim/commands';
import { standsAt } from '@/sim/map';
import type { Command, Id, Symbol, Vec, World } from '@/sim/types';
import type { Tool } from '../attach';
import type { Hit } from '../hit';

export type ZenOp = 'off' | 'add' | 'move' | 'remove';

export interface ZenTool extends Tool<Hit> {
  readonly op: ZenOp;
  readonly symbol: Symbol;
  /** The panel picks the op and the symbol. */
  set(o: Partial<Pick<ZenTool, 'op' | 'symbol'>>): void;
}

interface Options {
  world: () => Readonly<World>;
  view: View;
  commit: (cmd: Command) => void;
  /** Why it can't, by the pointer (screen px); null clears it. */
  say: (text: string | null, at?: Vec) => void;
}

export const NO_ROOM = 'No room for a station here';

export function zenStationTool({ world, view, commit, say }: Options): ZenTool {
  let held: Id | null = null; // the station pressed, for move and remove
  const tool: ZenTool = {
    op: 'off',
    symbol: 'res',
    set: (o) => void Object.assign(tool, o),
    onDown(p) {
      held = p.hit?.kind === 'station' ? p.hit.id : null;
      return tool.op === 'add' || (held !== null && (tool.op === 'move' || tool.op === 'remove'));
    },
    onMove(p) {
      if (tool.op === 'move' && held !== null)
        view.drop = { at: p.world, ok: standsAt(world(), p.world, held) };
    },
    onUp(p) {
      view.drop = null;
      const w = world();
      if (tool.op === 'add' && p.tap) {
        if (w.stations.length >= STATION_CAP) return say('The map is full', p.screen);
        if (!standsAt(w, p.world)) return say(NO_ROOM, p.screen);
        commit({ t: 'zen.station', op: 'add', pos: p.world, symbol: tool.symbol });
      } else if (tool.op === 'move' && held !== null && !p.tap) {
        if (!standsAt(w, p.world, held)) return say(NO_ROOM, p.screen);
        commit({ t: 'zen.station', op: 'move', id: held, pos: p.world });
      } else if (tool.op === 'remove' && held !== null && p.tap) {
        if (w.stations.find((s) => s.id === held)?.interchange)
          return commit({ t: 'interchange.remove', station: held });
        if (stationInUse(w, held)) return say('Take its lines off it first', p.screen);
        commit({ t: 'zen.station', op: 'remove', id: held });
      }
      say(null);
    },
    onCancel() {
      view.drop = null;
      held = null;
    },
  };
  return tool;
}
