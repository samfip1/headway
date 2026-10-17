// The draw-line tool (INPUT-003, FR-LINE-01). Press on a station and drag: each station the pointer passes over
// joins the new line, in order, if the sim would accept it (previewEdit). Passing back over the stop just added
// takes it off again. Release builds the line from 2 stops up; Esc or a cancelled pointer drops it. A refused step
// turns the preview red and says why. With every line in use, the drag pans the map and says so.
//
// The pointer is swept from its last position to its new one, so a fast drag can't skip a station between two
// move events. Leaving a station takes a little more than its hit radius, so a pointer resting on the edge of the
// stop just added doesn't take it off and put it back.
import type { Camera } from '@/render/camera';
import type { LinePreview } from '@/render/renderer';
import { previewEdit } from '@/sim/commands';
import { dist, distPointSegment } from '@/sim/geometry';
import { linePath } from '@/sim/line-geometry';
import { lineSlotFree, nextSlot } from '@/sim/lines';
import type { Command, Id, RejectReason, Vec, World } from '@/sim/types';
import type { PointerInfo, Tool } from '../attach';
import type { PointerKind } from '../gestures';
import { HIT_PX, HIT_PX_COARSE, type Hit } from '../hit';

/** A station is left at this multiple of the hit radius (entered at 1×). */
export const LEAVE = 1.25;

/** Stations within `r` of the pointer's sweep from `from` to `to`, in the order it reached them. */
export const sweep = (w: World, from: Vec, to: Vec, r: number): Id[] =>
  w.stations
    .filter((st) => distPointSegment(st.pos, from, to) <= r)
    .map((st) => ({ id: st.id, d: dist(st.pos, from) }))
    .sort((a, b) => a.d - b.d)
    .map((x) => x.id);

export interface DrawFeedback {
  /** Why the last step was refused, near the pointer (canvas CSS px); null takes the explanation away. */
  explain(reason: RejectReason | null, at?: Vec): void;
  /** A stop joined the line. */
  added(kind: PointerKind): void;
  /** A drag began on a station while every line is in use, so it pans instead. */
  full(): void;
}

export interface DrawLineDeps {
  world(): World;
  camera: Camera;
  view: { preview: LinePreview | null };
  commit(cmd: Command): void;
  feedback: DrawFeedback;
}

type State =
  | { mode: 'pan'; screen: Vec; told: boolean }
  | { mode: 'draw'; stops: Id[]; inside: Id | null; refused: Id | null; at: Vec; path: Vec[] };

/** The centre path line.create will build through `stops`; a lone first stop is just its station. */
const pathOf = (w: World, stops: Id[]): Vec[] =>
  stops.length > 1 ? linePath(w, stops, false) : [w.stations.find((st) => st.id === stops[0])!.pos];

export function drawLineTool(deps: DrawLineDeps): Tool<Hit> & { abort(): void } {
  const { camera, view, feedback } = deps;
  let s: State | null = null;

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || s?.mode !== 'draw') return;
    e.preventDefault(); // the hotkeys skip it: Esc here only drops the line
    abort();
  };
  const end = () => {
    s = null;
    view.preview = null;
    removeEventListener('keydown', onKey, true);
  };
  const abort = () => {
    if (s?.mode === 'draw') feedback.explain(null);
    end();
  };
  const publish = (d: Extract<State, { mode: 'draw' }>, slot: number) => {
    const band = [d.path[d.path.length - 1]!, d.at];
    view.preview = { slot, path: d.path, band, target: d.inside, invalid: d.refused !== null };
  };

  /** The pointer reached station `id`: add it, take it off again, or say why not. */
  const enter = (d: Extract<State, { mode: 'draw' }>, w: World, id: Id, p: PointerInfo<Hit>) => {
    d.inside = id;
    const last = d.stops[d.stops.length - 1];
    if (id === last) {
      if (d.stops.length > 1) d.stops.pop();
      d.refused = null;
      return;
    }
    const check = d.stops.includes(id)
      ? { ok: false, reason: 'duplicateStop' as const }
      : previewEdit(w, { t: 'line.create', stops: [...d.stops, id] });
    if (!check.ok) {
      d.refused = id;
      feedback.explain(check.reason!, p.screen);
      return;
    }
    d.stops.push(id);
    d.refused = null;
    feedback.explain(null);
    feedback.added(p.kind);
  };

  return {
    onDown(p) {
      if (p.hit?.kind !== 'station') return false;
      const w = deps.world();
      if (!lineSlotFree(w)) {
        s = { mode: 'pan', screen: p.screen, told: false };
        return true;
      }
      const stops = [p.hit.id];
      s = {
        mode: 'draw',
        stops,
        inside: p.hit.id,
        refused: null,
        at: p.world,
        path: pathOf(w, stops),
      };
      addEventListener('keydown', onKey, true);
      publish(s, nextSlot(w));
      return true;
    },
    onMove(p) {
      if (!s) return;
      if (s.mode === 'pan') {
        camera.panBy(p.screen.x - s.screen.x, p.screen.y - s.screen.y);
        s.screen = p.screen;
        if (!s.told) feedback.full();
        s.told = true;
        return;
      }
      const w = deps.world();
      const r = (p.kind === 'touch' ? HIT_PX_COARSE : HIT_PX) / camera.zoom;
      const from = s.at;
      const before = s.stops.length;
      const passed = sweep(w, from, p.world, r);
      for (const id of passed) if (id !== s.inside) enter(s, w, id, p);
      const here = s.inside;
      const inside = here === null ? null : w.stations.find((st) => st.id === here);
      if (!inside || dist(inside.pos, p.world) > r * LEAVE) {
        s.inside = null;
        s.refused = null; // off the refused station: back to the line's colour (the explanation stays a moment)
      }
      s.at = p.world;
      if (s.stops.length !== before || passed.length) s.path = pathOf(w, s.stops);
      publish(s, nextSlot(w));
    },
    onUp(p) {
      if (s?.mode === 'draw' && s.stops.length >= 2) {
        const cmd: Command = { t: 'line.create', stops: [...s.stops] };
        const check = previewEdit(deps.world(), cmd);
        if (check.ok) deps.commit(cmd);
        else feedback.explain(check.reason!, p.screen);
      }
      end();
    },
    onCancel: abort,
    abort,
  };
}
