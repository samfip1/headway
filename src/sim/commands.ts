// Player commands: validate, then mutate the world or emit `rejected` (tech spec §6). Never throws.
// A handler returns a RejectReason to refuse, or nothing on success. Handlers that change the network
// do `w.netVersion++` and emit `netChanged` themselves.
import {
  createLine,
  deleteLine,
  extendLine,
  insertStop,
  removeStop,
  replaceStops,
  truncateLine,
} from './lines';
import { STATION_CAP } from '@/content/balance';
import { SYMBOLS } from './city';
import { canSpend, refund, spend } from './inventory';
import { addStation, standsAt } from './map';
import { nextPassengerTick } from './passengers';
import { chooseUpgrade, endRun } from './progression';
import {
  addCar,
  addTrain,
  anchorTrains,
  moveTrain,
  remapTrains,
  removeCar,
  removeTrain,
  setTrainKind,
} from './trains';
import type { Command, Id, RejectReason, SimEvent, World } from './types';
import { lineCrossings } from './validate';

type Handler<T extends Command['t']> = (
  w: World,
  cmd: Extract<Command, { t: T }>,
  ev: SimEvent[],
) => RejectReason | undefined;

/**
 * Turn a station into an interchange (STATION-003): capacityOf and dwellFor read the flag. There is no way back in
 * Classic. It emits netChanged but leaves netVersion alone: no route, geometry or graph depends on the flag.
 */
const placeInterchange: Handler<'interchange.place'> = (w, { station }, ev) => {
  const s = w.stations.find((x) => x.id === station)!;
  if (s.interchange) return 'notAllowed';
  if (!spend(w, 'interchanges')) return 'noInterchange';
  s.interchange = true;
  ev.push({ tick: w.tick, e: 'netChanged', cause: 'interchange.place' });
  return undefined;
};

/** A line stops at the station, or a train is on its way there: Zen can't remove it yet. */
export const stationInUse = (w: Readonly<World>, id: Id): boolean =>
  w.lines.some((l) => l.stops.includes(id)) ||
  w.trains.some((t) => t.to === id || (t.pending?.kind === 'move' && t.pending.near === id));

/** Zen takes an interchange back (MODE-002, D-81). */
const removeInterchange: Handler<'interchange.remove'> = (w, { station }, ev) => {
  const s = w.stations.find((x) => x.id === station)!;
  if (!w.rules.interchangeRemovable || !s.interchange) return 'notAllowed';
  s.interchange = false;
  refund(w, 'interchanges');
  ev.push({ tick: w.tick, e: 'netChanged', cause: 'interchange.remove' });
  return undefined;
};

/**
 * Zen's station tool (MODE-002). Add puts a station of a symbol anywhere one could stand; move takes its lines with
 * it, paying or refunding their crossings; remove only works once no line stops there and no train is on its way,
 * so nothing is left heading for a station that's gone. Its waiting passengers give up.
 */
const zenStation: Handler<'zen.station'> = (w, cmd, ev) => {
  if (!w.rules.editableMap) return 'notAllowed';
  const done = () => void ev.push({ tick: w.tick, e: 'netChanged', cause: 'zen.station' });
  if (cmd.op === 'add') {
    if (!cmd.pos || !cmd.symbol || !SYMBOLS.includes(cmd.symbol) || w.stations.length >= STATION_CAP)
      return 'notAllowed';
    if (!standsAt(w, cmd.pos)) return 'noRoom';
    addStation(w, cmd.symbol, { x: cmd.pos.x, y: cmd.pos.y }, ev);
    return done();
  }
  const s = w.stations.find((x) => x.id === cmd.id);
  if (!s) return 'notAllowed';
  if (cmd.op === 'move') {
    if (!cmd.pos || !standsAt(w, cmd.pos, s.id)) return 'noRoom';
    const was = s.pos;
    s.pos = { x: cmd.pos.x, y: cmd.pos.y };
    w.netVersion++; // the geometry follows the station
    const lines = w.lines.filter((l) => l.stops.includes(s.id));
    const cost = lines.map((l) => lineCrossings(w, l.stops, l.loop));
    const extra = lines.reduce((n, l, i) => n + cost[i]! - l.crossings, 0);
    if (extra > 0 && !canSpend(w, 'crossings', extra)) {
      s.pos = was;
      w.netVersion++;
      return 'noCrossing';
    }
    lines.forEach((l, i) => {
      const d = cost[i]! - l.crossings;
      if (d > 0) spend(w, 'crossings', d);
      else refund(w, 'crossings', -d);
      l.crossings = cost[i]!;
    });
    return done();
  }
  if (stationInUse(w, s.id)) return 'inUse';
  w.stations.splice(w.stations.indexOf(s), 1);
  w.stats.lost += s.waiting.length;
  if (s.interchange) refund(w, 'interchanges');
  w.netVersion++;
  return done();
};

/** Zen's passenger slider: 0 stops them, 2 is twice the mode's pace. Every station's next one is timed again. */
const zenDemand: Handler<'zen.demand'> = (w, { scale }) => {
  if (!w.rules.editableMap || !(scale >= 0 && scale <= 2)) return 'notAllowed';
  w.zenDemand = scale;
  for (const s of w.stations) s.nextSpawnTick = nextPassengerTick(w, s.symbol);
  return undefined;
};

/** The player ends a run that can't be lost (Endless): it stops there, with its summary and no cause. */
const endRunNow: Handler<'run.end'> = (w, _, ev) => {
  if (w.rules.gameOver) return 'notAllowed';
  endRun(w, null, ev);
  return undefined;
};

// One handler per command type; the mapped type makes a missing one a compile error.
const handlers: { [T in Command['t']]: Handler<T> } = {
  'line.create': createLine,
  'line.extend': extendLine,
  'line.insert': insertStop,
  'line.removeStop': removeStop,
  'line.truncate': truncateLine,
  'line.delete': deleteLine,
  'line.replaceStops': replaceStops,
  'train.add': addTrain,
  'train.move': moveTrain,
  'train.remove': removeTrain,
  'train.kind': setTrainKind,
  'car.add': addCar,
  'car.remove': removeCar,
  'interchange.place': placeInterchange,
  'interchange.remove': removeInterchange,
  'upgrade.choose': chooseUpgrade,
  'zen.station': zenStation,
  'zen.demand': zenDemand,
  'run.end': endRunNow,
};

const has = (list: readonly { id: Id }[], id: Id) => list.some((x) => x.id === id);

/** Every id a command refers to exists, so handlers can look entities up without re-checking. */
function idsKnown(w: World, c: Command): boolean {
  if ('line' in c && !has(w.lines, c.line)) return false;
  if ('train' in c && !has(w.trains, c.train)) return false;
  if ('station' in c && !has(w.stations, c.station)) return false;
  if ('stop' in c && !has(w.stations, c.stop)) return false;
  if ('near' in c && !has(w.stations, c.near)) return false;
  if ('stops' in c && !c.stops.every((id) => has(w.stations, id))) return false;
  if ('id' in c && c.id !== undefined && !has(w.stations, c.id)) return false;
  return true;
}

/**
 * Apply one command at the current tick. `step` calls it before the systems run; while paused the engine calls it
 * directly (the spec's `applyCommandNow`). It never changes `tick`.
 */
export function applyCommand(w: World, cmd: Command, ev: SimEvent[]): void {
  const version = w.netVersion;
  const anchors = anchorTrains(w); // where every train is, in terms that survive an edit (TRAIN-004)
  // A command from an older replay may name a type this version no longer has.
  const reason: RejectReason | undefined = !Object.hasOwn(handlers, cmd.t)
    ? 'notAllowed'
    : !idsKnown(w, cmd)
      ? 'unknownId'
      : (handlers[cmd.t] as (w: World, cmd: Command, ev: SimEvent[]) => RejectReason | undefined)(w, cmd, ev);
  if (reason) ev.push({ tick: w.tick, e: 'rejected', cmd: cmd.t, reason });
  else if (w.netVersion !== version) remapTrains(w, anchors);
}

type LineCommand = Extract<Command, { t: `line.${string}` }>;

/**
 * Dry-run a line edit for the input tools (LINE-002): the real handlers, run on a copy of only what a line edit
 * touches (the lines array, the edited line, the inventory), with no trains. `crossingDelta` > 0 means crossings
 * would be spent.
 * Lives here, not in validate.ts, so validate → commands → lines → validate is not an import cycle.
 * @example
 * const p = previewEdit(world, { t: 'line.extend', line: 4, end: 'tail', stop: 9 });
 * if (!p.ok) tint('red', p.reason);
 */
export function previewEdit(
  w: World,
  cmd: LineCommand,
): { ok: boolean; reason?: RejectReason; crossingDelta: number } {
  const target = 'line' in cmd ? cmd.line : undefined;
  const copy: World = {
    ...w,
    lines: w.lines.map((l) => (l.id === target ? { ...l } : l)), // handlers replace stops, never mutate them
    inv: { ...w.inv, owned: { ...w.inv.owned } },
    // No trains: the outcome never depends on them, and a shared list would take the new line's train and have
    // the running ones remapped onto the previewed network.
    trains: [],
  };
  const ev: SimEvent[] = [];
  applyCommand(copy, cmd, ev);
  for (const e of ev) if (e.e === 'rejected') return { ok: false, reason: e.reason, crossingDelta: 0 };
  const held = (x: World) => x.lines.reduce((n, l) => n + l.crossings, 0);
  return { ok: true, crossingDelta: held(copy) - held(w) };
}
