// Drag and drop (INPUT-005, FR-TRAIN-02): a locomotive from the dock onto a line, a carriage onto a train, an
// interchange onto a station, or a train already running onto another line. One controller spans the DOM and the
// canvas: a dock item hands it the press (`pick`), and a press on a train reaches it as a canvas tool. While
// something is carried, only what it goes onto is tested, and the halo where it would land is accent, or danger
// with the reason by the pointer. Letting go over the map queues the command; anywhere else, or Esc, cancels.
// A train can also go onto the dock, which sends it to the depot (INPUT-007); a tap on a train opens its popover.
//
// From the dock a mouse or pen picks up once the press moves 6 px, and touch after a 250 ms long press (moving
// first leaves it a tap). A pick-up that became a drag eats the click that follows, so the item's popover stays
// shut; a press that never moved is left alone and opens it.
import type { Camera } from '@/render/camera';
import type { Resource } from '@/render/symbols';
import { canSpend } from '@/sim/inventory';
import { trainPos } from '@/sim/trains';
import type { Command, Id, Vec, World } from '@/sim/types';
import type { PointerInfo, Tool } from '../attach';
import { DRAG_THRESHOLD, type PointerKind } from '../gestures';
import { HIT_PX, HIT_PX_COARSE, type Hit, hitLeg, hitStation, hitTrain } from '../hit';

/** What is being carried. */
export type Carry = { kind: 'locos' | 'cars' | 'interchanges' } | { kind: 'train'; id: Id };

/** How long a finger rests on a dock item to pick it up, ms. */
export const LONG_PRESS_MS = 250;

const GLYPH: Record<Carry['kind'], Resource> = {
  locos: 'loco',
  cars: 'car',
  interchanges: 'interchange',
  train: 'loco',
};

/** Where a carried thing would land under `p` (world units, within `r`): the command, the halo's centre, and why it can't, if it can't. */
export function aim(
  w: World,
  c: Carry,
  p: Vec,
  r: number,
): { cmd: Command; at: Vec; why: string | null } | null {
  if (c.kind === 'interchanges') {
    const hit = hitStation(w, p, r);
    const s = hit?.kind === 'station' && w.stations.find((x) => x.id === hit.id);
    if (!s) return null;
    const why = s.interchange
      ? 'Already an interchange'
      : canSpend(w, 'interchanges')
        ? null
        : 'No interchanges left';
    return { cmd: { t: 'interchange.place', station: s.id }, at: s.pos, why };
  }
  if (c.kind === 'cars') {
    const hit = hitTrain(w, p, r);
    const t = hit && w.trains.find((x) => x.id === hit.id);
    if (!t) return null;
    return {
      cmd: { t: 'car.add', train: t.id },
      at: trainPos(w, t),
      why:
        t.kind === 'bullet'
          ? 'Bullet trains take no carriages'
          : canSpend(w, 'cars')
            ? null
            : 'No carriages left',
    };
  }
  // Onto a line: the train comes in at the stop nearer the pointer
  const hit = hitLeg(w, p, r);
  const line = hit?.kind === 'leg' && w.lines.find((l) => l.id === hit.line);
  if (!hit || hit.kind !== 'leg' || !line) return null;
  const near = line.stops[(hit.leg + (hit.t < 0.5 ? 0 : 1)) % line.stops.length]!;
  const at = w.stations.find((s) => s.id === near)!.pos;
  if (c.kind !== 'train')
    return {
      cmd: { t: 'train.add', line: line.id, near },
      at,
      why: canSpend(w, 'locos') ? null : 'No locomotives left',
    };
  const t = w.trains.find((x) => x.id === c.id);
  if (!t) return null; // gone to the depot meanwhile
  const why = (t.line ?? t.rejoin) === line.id ? 'Already runs on this line' : null;
  return { cmd: { t: 'train.move', train: t.id, line: line.id, near }, at, why };
}

/** The picture under the pointer while something is carried (DragGhost). Page CSS px. */
export interface Ghost {
  show(glyph: Resource): void;
  move(x: number, y: number, kind: PointerKind): void;
  hide(): void;
}

export interface DropDeps {
  world(): World;
  camera: Camera;
  canvas: HTMLCanvasElement;
  view: { drop?: { at: Vec; ok: boolean } | null };
  commit(cmd: Command): void;
  ghost(): Ghost | null;
  /** Why it can't go here, by the pointer (canvas CSS px); null takes it away. `dropped`: it was let go there. */
  say(why: string | null, at?: Vec, dropped?: boolean): void;
  /** Something was picked up (a buzz on touch). */
  picked(kind: PointerKind): void;
  /** A train was tapped. */
  tapped(id: Id): void;
}

export function dropTool(
  deps: DropDeps,
): Tool<Hit> & { pick(c: Carry, e: PointerEvent): void; abort(): void } {
  const { camera, canvas, view } = deps;
  let carry: Carry | null = null;
  let kind: PointerKind = 'mouse';
  let target: { cmd: Command; at: Vec | null; why: string | null } | null = null;
  let dock: Element | null = null; // the dock, while a carried train is over it
  let local: Vec = { x: 0, y: 0 };
  let said: string | null = null;
  let pressed: Id | null = null; // the train a canvas press landed on
  let unlisten: (() => void) | null = null; // the dock press's document listeners

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !carry) return;
    e.preventDefault(); // Esc here only drops what is carried
    abort();
  };
  const overDock = (el: Element | null) => {
    if (el === dock) return;
    dock?.removeAttribute('data-over');
    el?.setAttribute('data-over', '');
    dock = el;
  };
  const say = (why: string | null, dropped = false) => {
    if (why !== said || dropped) deps.say(why, local, dropped);
    said = why;
  };

  const begin = (c: Carry, k: PointerKind) => {
    carry = c;
    kind = k;
    deps.ghost()?.show(GLYPH[c.kind]);
    deps.picked(k);
    addEventListener('keydown', onKey, true);
  };
  /** The pointer is at (x, y) on the page. */
  const move = (x: number, y: number) => {
    if (!carry) return;
    deps.ghost()?.move(x, y, kind);
    const box = canvas.getBoundingClientRect();
    local = { x: x - box.left, y: y - box.top };
    const el = document.elementFromPoint(x, y);
    overDock((carry.kind === 'train' && el?.closest('[data-dock]')) || null);
    const r = (kind === 'touch' ? HIT_PX_COARSE : HIT_PX) / camera.zoom;
    target =
      dock && carry.kind === 'train'
        ? { cmd: { t: 'train.remove', train: carry.id }, at: null, why: null }
        : el === canvas // not over the HUD, nor off the map
          ? aim(deps.world(), carry, camera.screenToWorld(local, { x: 0, y: 0 }), r)
          : null;
    view.drop = target?.at ? { at: target.at, ok: !target.why } : null;
    say(target?.why ?? null);
  };
  const end = () => {
    carry = null;
    target = null;
    pressed = null;
    view.drop = null;
    overDock(null);
    deps.ghost()?.hide();
    unlisten?.();
    unlisten = null;
    removeEventListener('keydown', onKey, true);
  };
  /** Let go: queue the command, or say why not. */
  const drop = () => {
    if (target?.why) say(target.why, true);
    else if (target) deps.commit(target.cmd);
    end();
  };
  const abort = () => {
    if (carry) say(null);
    end();
  };

  /** A press on a dock item: picked up once it is a drag (mouse, pen) or held still for a moment (touch). */
  const pick = (c: Carry, e: PointerEvent) => {
    if (carry || unlisten || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const k = e.pointerType as PointerKind;
    const { pointerId: id, clientX: x0, clientY: y0 } = e;
    let at = { x: x0, y: y0 };
    const lift = () => {
      begin(c, k);
      camera.held = true; // the map stays put under the drag
      move(at.x, at.y);
    };
    const timer = k === 'touch' ? setTimeout(lift, LONG_PRESS_MS) : undefined;
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      at = { x: ev.clientX, y: ev.clientY };
      if (carry) return move(at.x, at.y);
      if (Math.hypot(at.x - x0, at.y - y0) <= DRAG_THRESHOLD[k]) return;
      if (k === 'touch')
        stop(); // moved before the long press: not a pick-up
      else lift();
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      if (carry) {
        swallowClick();
        if (ev.type === 'pointerup') drop();
        else abort();
      }
      stop();
    };
    const stop = () => unlisten?.();
    const types = ['pointermove', 'pointerup', 'pointercancel'] as const;
    const fns = [onMove, onUp, onUp];
    types.forEach((t, i) => document.addEventListener(t, fns[i]!));
    unlisten = () => {
      clearTimeout(timer);
      types.forEach((t, i) => document.removeEventListener(t, fns[i]!));
      unlisten = null;
      camera.held = false;
    };
  };

  /** A press on a train on the map: dragged, it is carried to another line. */
  const onCanvas = (p: PointerInfo<Hit>) => {
    const box = canvas.getBoundingClientRect();
    move(p.screen.x + box.left, p.screen.y + box.top);
  };
  return {
    pick,
    abort,
    onDown(p) {
      pressed = p.hit?.kind === 'train' ? p.hit.id : null;
      return pressed !== null;
    },
    onMove(p) {
      if (!carry && pressed !== null) begin({ kind: 'train', id: pressed }, p.kind);
      onCanvas(p);
    },
    onUp(p) {
      if (p.tap && pressed !== null) deps.tapped(pressed);
      else if (carry) {
        onCanvas(p);
        drop();
      }
      pressed = null;
    },
    onCancel: abort,
  };
}

/** Eats the click a drag's release is about to cause, so it doesn't reach the item it started on. */
function swallowClick() {
  const eat = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };
  document.addEventListener('click', eat, true);
  setTimeout(() => document.removeEventListener('click', eat, true));
}
