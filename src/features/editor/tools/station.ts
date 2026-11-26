// The City Creator's station tool (CITY-002). A tap on the map puts a station there, of the kind picked in the
// inspector, on the grid with Shift; a tap on a station picks it instead. A drag moves the map. A station can go
// where the game wouldn't put one: it is marked, and the map can't be saved until it's moved (CITY-005).
import type { Tool } from '@/input/attach';
import type { Camera } from '@/render/camera';
import type { CityConfig, Vec } from '@/sim/types';
import { type EditorHit, pickOf, place, type Selection } from '../state';

interface Options {
  camera: Camera;
  city: () => CityConfig;
  shift: () => boolean;
  add(pos: Vec): void;
  pick(s: Selection): void;
}

export function stationTool(o: Options): Tool<EditorHit> {
  let last = { x: 0, y: 0 };
  return {
    onDown(p) {
      last = p.screen;
      return true;
    },
    onMove(p) {
      o.camera.panBy(p.screen.x - last.x, p.screen.y - last.y);
      last = p.screen;
    },
    onUp(p) {
      if (!p.tap) return;
      const { w, h } = o.city().bounds;
      if (p.hit?.kind === 'station') o.pick(pickOf(p.hit));
      else if (p.world.x >= 0 && p.world.y >= 0 && p.world.x <= w && p.world.y <= h)
        o.add(place(o.city(), p.world, o.shift()));
    },
    onCancel() {},
  };
}
