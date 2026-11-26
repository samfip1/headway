// The City Creator's select tool (CITY-001, CITY-002). A tap picks what is under it, or clears the pick on bare
// land. A drag from a station moves it, and the rest of the pick with it if it was picked, as one step; Shift keeps
// the pressed station on the grid. A drag from anywhere else draws a marquee and picks the stations inside it.
import type { Tool } from '@/input/attach';
import type { Box } from '@/render/camera';
import type { Vec, World } from '@/sim/types';
import { type EditorHit, pickOf, place, type Selection } from '../state';

interface Options {
  /** The preview world: a drag moves its stations as it goes, and the draft changes once, at the end. */
  world: () => World;
  selection: () => Selection;
  shift: () => boolean;
  pick(s: Selection): void;
  move(ids: number[], by: Vec): void;
  /** The marquee in world units while one is drawn; null when it's gone. */
  marquee(box: Box | null): void;
  /** Puts the preview back as the draft has it (a drag cancelled). */
  restore(): void;
}

const boxOf = (a: Vec, b: Vec): Box => ({
  x0: Math.min(a.x, b.x),
  y0: Math.min(a.y, b.y),
  x1: Math.max(a.x, b.x),
  y1: Math.max(a.y, b.y),
});

export function selectTool(o: Options): Tool<EditorHit> {
  let from: Vec = { x: 0, y: 0 };
  let moving: { ids: number[]; at: Vec[]; anchor: number; by: Vec } | null = null;
  let box: Box | null = null;
  return {
    onDown(p) {
      from = p.world;
      box = null;
      moving = null;
      if (p.hit?.kind === 'station') {
        const sel = o.selection();
        const i = p.hit.index;
        const ids = sel?.kind === 'stations' && sel.ids.includes(i) ? sel.ids : [i];
        const at = ids.map((id) => ({ ...o.world().stations[id]!.pos }));
        moving = { ids, at, anchor: ids.indexOf(i), by: { x: 0, y: 0 } };
      }
      return true;
    },
    onMove(p) {
      const w = o.world();
      if (moving) {
        // Where the pressed station lands (on the grid with Shift), and the others the same way
        const a = moving.at[moving.anchor]!;
        const to = place(w.city, { x: a.x + p.world.x - from.x, y: a.y + p.world.y - from.y }, o.shift());
        moving.by = { x: to.x - a.x, y: to.y - a.y };
        moving.ids.forEach((id, k) => {
          const q = moving!.at[k]!;
          w.stations[id]!.pos = place(w.city, { x: q.x + moving!.by.x, y: q.y + moving!.by.y });
        });
      } else {
        box = boxOf(from, p.world);
        o.marquee(box);
      }
    },
    onUp(p) {
      if (p.tap) o.pick(pickOf(p.hit));
      else if (moving) o.move(moving.ids, moving.by);
      else if (box) {
        const b = box;
        const ids = o
          .world()
          .stations.flatMap((s, i) =>
            s.pos.x >= b.x0 && s.pos.x <= b.x1 && s.pos.y >= b.y0 && s.pos.y <= b.y1 ? [i] : [],
          );
        o.pick(ids.length ? { kind: 'stations', ids } : null);
        o.marquee(null);
      }
      moving = null;
      box = null;
    },
    onCancel() {
      if (moving) o.restore();
      if (box) o.marquee(null);
      moving = null;
      box = null;
    },
  };
}
