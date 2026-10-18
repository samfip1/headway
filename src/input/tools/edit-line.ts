// The edit-line tool (INPUT-004, FR-LINE-03/04). Two gestures, each previewed live and committed on release:
// - Tab drag: press a terminus tab and drag. Stations the pointer passes over join that end, in order. Passing over
//   a stop already on the line cuts the line back to it; passing over the other terminus closes a loop (3 stops
//   up), or, once cut back to 2 stops, deletes the line (D-112). Once closed, passing back over a stop opens it
//   again there.
// - Segment drag: pick up a leg and drop it on a station. A station off the line goes in between the leg's two
//   stops. The stop just beyond either end of the leg makes the line skip the stop in between, which removes it.
//   Off a station, the drop changes nothing.
// Every step is checked with previewEdit; a refused one turns the preview red and says why. Release sends one
// command: the plain edit when that's all the drag did, else one atomic line.replaceStops.
import { previewEdit } from '@/sim/commands';
import { dist } from '@/sim/geometry';
import { linePath } from '@/sim/line-geometry';
import type { Command, Id, Line, RejectReason, Vec, World } from '@/sim/types';
import type { PointerInfo, Tool } from '../attach';
import { HIT_PX, HIT_PX_COARSE, type Hit } from '../hit';
import { type DrawFeedback, type DrawLineDeps, LEAVE, sweep } from './draw-line';

export interface EditLineDeps extends Omit<DrawLineDeps, 'feedback'> {
  feedback: Pick<DrawFeedback, 'explain' | 'added'>;
}

interface State {
  from: Line; // a copy of the line at the press
  grip: { end: 'head' | 'tail' } | { leg: number };
  stops: Id[]; // the result so far, in the line's own order
  loop: boolean;
  inside: Id | null;
  refused: Id | null;
  at: Vec;
  path: Vec[];
}

const same = (a: readonly Id[], b: readonly Id[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const without = (a: readonly Id[], i: number) => a.filter((_, k) => k !== i);

type LineCommand = Extract<Command, { t: `line.${string}` }>;

/** The one plain command that turns `from` into `stops`/`loop`, or line.replaceStops; null if nothing changes. */
export function commandFor(from: Line, stops: Id[], loop: boolean): LineCommand | null {
  const s = from.stops;
  const line = from.id;
  if (stops.length < 2) return { t: 'line.delete', line };
  if (loop === from.loop && same(stops, s)) return null;
  if (!from.loop && loop && same(stops, s)) return { t: 'line.extend', line, end: 'tail', stop: s[0]! };
  if (!from.loop && !loop) {
    if (same(stops.slice(0, -1), s)) return { t: 'line.extend', line, end: 'tail', stop: stops.at(-1)! };
    if (same(stops.slice(1), s)) return { t: 'line.extend', line, end: 'head', stop: stops[0]! };
    if (same(stops, s.slice(0, -1))) return { t: 'line.truncate', line, end: 'tail' };
    if (same(stops, s.slice(1))) return { t: 'line.truncate', line, end: 'head' };
    const i = s.findIndex((x, k) => x !== stops[k]);
    if (same(without(s, i), stops)) return { t: 'line.removeStop', line, stop: s[i]! };
  }
  if (loop === from.loop) {
    const i = stops.findIndex((x, k) => x !== s[k]);
    if (i > 0 && same(without(stops, i), s)) return { t: 'line.insert', line, after: i - 1, stop: stops[i]! };
  }
  return { t: 'line.replaceStops', line, stops, loop };
}

/** Where a tab drag over station `id` takes the line, or the reason it can't. Works end-first, then turns back. */
function tabStep(d: State, end: 'head' | 'tail', id: Id): { stops: Id[]; loop: boolean } | RejectReason {
  const flip = (a: Id[]) => (end === 'tail' ? a : [...a].reverse());
  const ord = flip(d.stops); // the far end first, the dragged end last
  const k = ord.indexOf(id);
  if (d.loop) {
    if (k < 0) return 'notAllowed'; // a loop has no end to extend
    return k === 0 ? { stops: d.stops, loop: true } : { stops: flip(ord.slice(0, k + 1)), loop: false };
  }
  // The other terminus closes a loop; with only 2 stops left it cuts the line back to 1 stop, which deletes it
  if (k === 0 && ord.length > 2) return { stops: d.stops, loop: true };
  return { stops: flip(k >= 0 ? ord.slice(0, k + 1) : [...ord, id]), loop: false };
}

/** Where dropping leg `leg` on station `id` takes the line, or the reason it can't. */
function legStep(from: Line, leg: number, id: Id): { stops: Id[]; loop: boolean } | RejectReason {
  const s = from.stops;
  const n = s.length;
  const at = (k: number) => (from.loop ? s[(k + n) % n] : s[k]);
  const loop = from.loop;
  if (id === at(leg) || id === at(leg + 1)) return { stops: s, loop };
  if (!s.includes(id)) return { stops: s.toSpliced(leg + 1, 0, id), loop };
  if (id === at(leg + 2)) return { stops: without(s, (leg + 1) % n), loop }; // skips the leg's far stop
  if (id === at(leg - 1)) return { stops: without(s, leg), loop }; // skips its near stop
  return 'duplicateStop';
}

export function editLineTool(deps: EditLineDeps): Tool<Hit> & { abort(): void } {
  const { camera, view, feedback } = deps;
  let s: State | null = null;

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !s) return;
    e.preventDefault(); // the hotkeys skip it: Esc here only drops the edit
    abort();
  };
  const end = () => {
    s = null;
    view.preview = null;
    removeEventListener('keydown', onKey, true);
  };
  const abort = () => {
    if (s) feedback.explain(null);
    end();
  };
  const pos = (w: World, id: Id) => w.stations.find((st) => st.id === id)!.pos;
  const publish = (d: State, w: World) => {
    const moved = d.loop !== d.from.loop || !same(d.stops, d.from.stops);
    let band: Vec[];
    let target = d.inside;
    if ('leg' in d.grip) {
      // The picked-up leg hangs from its two stops to the pointer, or from the station it would drop on
      const s = d.from.stops;
      band =
        moved && d.inside !== null
          ? [pos(w, d.inside), d.at]
          : [pos(w, s[d.grip.leg]!), d.at, pos(w, s[(d.grip.leg + 1) % s.length]!)];
      if (!moved && d.refused === null) target = null; // over one of its own stops: dropping there does nothing
    } else {
      // From the dragged end; once a loop closes, from the stop it closed on
      band = [pos(w, ((d.grip.end === 'tail') !== d.loop ? d.stops.at(-1) : d.stops[0])!), d.at];
    }
    view.preview = {
      slot: d.from.slot,
      line: d.from.id,
      path: d.path,
      band,
      target,
      invalid: d.refused !== null,
    };
  };

  /** Move the result to `next` if the sim would take it, else say why. */
  const go = (
    d: State,
    w: World,
    id: Id,
    next: { stops: Id[]; loop: boolean } | RejectReason,
    p: PointerInfo<Hit>,
  ) => {
    if (typeof next === 'string') {
      d.refused = id;
      feedback.explain(next, p.screen);
      return;
    }
    d.refused = null;
    if (next.loop === d.loop && same(next.stops, d.stops)) return;
    // Checked as the very command release would send, so the preview and the result can't disagree
    const cmd = commandFor(d.from, next.stops, next.loop);
    const { reason } = cmd ? previewEdit(w, cmd) : {}; // back to how the line was: always fine
    if (reason) {
      d.refused = id;
      feedback.explain(reason, p.screen);
      return;
    }
    d.stops = next.stops;
    d.loop = next.loop;
    d.path = linePath(w, d.stops, d.loop);
    feedback.explain(null);
    if (cmd) feedback.added(p.kind);
  };

  return {
    onDown(p) {
      const hit = p.hit;
      if (hit?.kind !== 'tab' && hit?.kind !== 'leg') return false;
      const w = deps.world();
      const line = w.lines.find((l) => l.id === hit.line);
      if (!line) return false;
      const from = { ...line, stops: [...line.stops] };
      s = {
        from,
        grip: hit.kind === 'tab' ? { end: hit.end } : { leg: hit.leg },
        stops: from.stops,
        loop: from.loop,
        inside: null,
        refused: null,
        at: p.world,
        path: linePath(w, from.stops, from.loop),
      };
      addEventListener('keydown', onKey, true);
      publish(s, w);
      return true;
    },
    onMove(p) {
      if (!s) return;
      const w = deps.world();
      const r = (p.kind === 'touch' ? HIT_PX_COARSE : HIT_PX) / camera.zoom;
      if ('end' in s.grip) {
        // Every station passed over since the last move counts, so a fast drag can't skip one
        for (const id of sweep(w, s.at, p.world, r))
          if (id !== s.inside) {
            s.inside = id;
            go(s, w, id, tabStep(s, s.grip.end, id), p);
          }
      } else {
        // Only where the leg is dropped counts
        const id = sweep(w, p.world, p.world, r)[0];
        if (id !== undefined && id !== s.inside) {
          s.inside = id;
          go(s, w, id, legStep(s.from, s.grip.leg, id), p);
        }
      }
      const here = s.inside;
      if (here !== null && dist(pos(w, here), p.world) > r * LEAVE) {
        s.inside = null;
        s.refused = null;
        if ('leg' in s.grip) go(s, w, here, { stops: s.from.stops, loop: s.from.loop }, p); // dropped off it: no change
      }
      s.at = p.world;
      publish(s, w);
    },
    onUp(p) {
      const cmd = s && commandFor(s.from, s.stops, s.loop);
      if (cmd) {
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
