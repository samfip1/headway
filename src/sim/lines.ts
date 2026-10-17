// Line edit handlers (LINE-001, product spec FR-LINE-01..05). Ids are already validated by applyCommand.
// Each returns a RejectReason, or nothing on success; a success bumps netVersion once and emits netChanged.
import { canSpend, refund, spend } from './inventory';
import { lineCap } from './progression';
import { placeTrain } from './trains';
import type { Command, Id, Line, RejectReason, SimEvent, World } from './types';
import { lineCrossings } from './validate';

type Cmd<T extends Command['t']> = Extract<Command, { t: T }>;
type Result = RejectReason | undefined;

const lineOf = (w: World, id: Id) => w.lines.find((l) => l.id === id) as Line;

function changed(w: World, cmd: Command, ev: SimEvent[]): undefined {
  w.netVersion++;
  ev.push({ tick: w.tick, e: 'netChanged', cause: cmd.t });
  return undefined;
}

function removeLine(w: World, line: Line): void {
  w.lines.splice(w.lines.indexOf(line), 1);
  refund(w, 'lines');
  refund(w, 'crossings', line.crossings);
}

/** Give a line new stops, paying or refunding the crossing difference. Fewer than 2 stops deletes it. */
function reshape(w: World, line: Line, stops: Id[], loop: boolean, cmd: Command, ev: SimEvent[]): Result {
  if (stops.length < 2) {
    removeLine(w, line);
    return changed(w, cmd, ev);
  }
  const cost = lineCrossings(w, stops, loop);
  const extra = cost - line.crossings;
  if (extra > 0 && !spend(w, 'crossings', extra)) return 'noCrossing';
  if (extra < 0) refund(w, 'crossings', -extra);
  line.stops = stops;
  line.loop = loop;
  line.crossings = cost;
  return changed(w, cmd, ev);
}

/**
 * A new line can be started: one is in stock and there's a slot for it under the city's and the mode's caps. In
 * Zen, with no stock to run out, the slots are the limit. The draw tool asks first.
 */
export const lineSlotFree = (w: Readonly<World>): boolean =>
  canSpend(w as World, 'lines') && w.lines.length < lineCap(w);

/** The slot a new line takes: the lowest free one (owned lines ≤ maxLines keeps it in range). */
export function nextSlot(w: Readonly<World>): number {
  let slot = 0;
  while (w.lines.some((l) => l.slot === slot)) slot++;
  return slot;
}

export function createLine(w: World, cmd: Cmd<'line.create'>, ev: SimEvent[]): Result {
  const { stops } = cmd;
  if (stops.length < 2) return 'tooShort';
  if (new Set(stops).size !== stops.length) return 'duplicateStop';
  if (!lineSlotFree(w)) return 'noLineSlot';
  const crossings = lineCrossings(w, stops, false);
  if (!canSpend(w, 'crossings', crossings)) return 'noCrossing';
  spend(w, 'lines');
  spend(w, 'crossings', crossings);
  const slot = nextSlot(w);
  const id = w.nextId++;
  w.lines.push({ id, slot, stops: [...stops], loop: false, crossings });
  changed(w, cmd, ev); // first: the train reads the geometry cache, keyed by netVersion
  if (spend(w, 'locos')) placeTrain(w, id, stops[0]!); // a new line gets a train when a locomotive is free
  return undefined;
}

/** Extend from a terminus. Extending onto the other terminus closes a loop (needs ≥ 3 stops). */
export function extendLine(w: World, cmd: Cmd<'line.extend'>, ev: SimEvent[]): Result {
  if (w.rules.lockLines) return 'locked';
  const line = lineOf(w, cmd.line);
  if (line.loop) return 'notAllowed';
  const head = cmd.end === 'head';
  const otherEnd = head ? line.stops[line.stops.length - 1] : line.stops[0];
  if (cmd.stop === otherEnd)
    return line.stops.length < 3 ? 'tooShort' : reshape(w, line, line.stops, true, cmd, ev);
  if (line.stops.includes(cmd.stop)) return 'duplicateStop';
  return reshape(w, line, head ? [cmd.stop, ...line.stops] : [...line.stops, cmd.stop], false, cmd, ev);
}

/** Insert after stops[after]. On a loop, after = last index inserts on the closing segment. */
export function insertStop(w: World, cmd: Cmd<'line.insert'>, ev: SimEvent[]): Result {
  if (w.rules.lockLines) return 'locked';
  const line = lineOf(w, cmd.line);
  const lastGap = line.stops.length - (line.loop ? 1 : 2);
  if (!Number.isInteger(cmd.after) || cmd.after < 0 || cmd.after > lastGap) return 'notAllowed';
  if (line.stops.includes(cmd.stop)) return 'duplicateStop';
  const stops = [...line.stops];
  stops.splice(cmd.after + 1, 0, cmd.stop);
  return reshape(w, line, stops, line.loop, cmd, ev);
}

/** Remove a stop. On a loop this opens the loop where the stop was: A B C D minus B → C D A. */
export function removeStop(w: World, cmd: Cmd<'line.removeStop'>, ev: SimEvent[]): Result {
  if (w.rules.lockLines) return 'locked';
  const line = lineOf(w, cmd.line);
  const i = line.stops.indexOf(cmd.stop);
  if (i < 0) return 'notAllowed';
  const stops = line.loop
    ? [...line.stops.slice(i + 1), ...line.stops.slice(0, i)]
    : line.stops.filter((_, j) => j !== i);
  return reshape(w, line, stops, false, cmd, ev);
}

/** Drag a terminus tab back by one stop. Loops have no tabs. */
export function truncateLine(w: World, cmd: Cmd<'line.truncate'>, ev: SimEvent[]): Result {
  if (w.rules.lockLines) return 'locked';
  const line = lineOf(w, cmd.line);
  if (line.loop) return 'notAllowed';
  return reshape(w, line, cmd.end === 'head' ? line.stops.slice(1) : line.stops.slice(0, -1), false, cmd, ev);
}

/**
 * A whole new stop list for an existing line, applied atomically: what the edit tool sends when one drag is more
 * than one plain edit (truncating by several stops, a bypass on a loop). It never deletes the line.
 */
export function replaceStops(w: World, cmd: Cmd<'line.replaceStops'>, ev: SimEvent[]): Result {
  if (w.rules.lockLines) return 'locked';
  const { stops, loop } = cmd;
  if (stops.length < (loop ? 3 : 2)) return 'tooShort';
  if (new Set(stops).size !== stops.length) return 'duplicateStop';
  return reshape(w, lineOf(w, cmd.line), [...stops], loop, cmd, ev);
}

/** Refunds the line slot and its crossings. Its trains are TRAIN-004's job. */
export function deleteLine(w: World, cmd: Cmd<'line.delete'>, ev: SimEvent[]): Result {
  if (w.rules.lockLines) return 'locked';
  removeLine(w, lineOf(w, cmd.line));
  return changed(w, cmd, ev);
}

/** Violations of the line rules, one message each; [] when every line is valid. Used by fuzz tests. */
export function lineInvariant(w: World): string[] {
  const out: string[] = [];
  const stationIds = new Set(w.stations.map((s) => s.id));
  const slots = new Set<number>();
  for (const l of w.lines) {
    const min = l.loop ? 3 : 2;
    if (l.stops.length < min) out.push(`line ${l.id}: ${l.stops.length} stops, needs ${min}`);
    if (new Set(l.stops).size !== l.stops.length) out.push(`line ${l.id}: repeats a stop`);
    if (!l.stops.every((s) => stationIds.has(s))) out.push(`line ${l.id}: stops at a missing station`);
    if (slots.has(l.slot)) out.push(`line ${l.id}: slot ${l.slot} already taken`);
    slots.add(l.slot);
    const cost = lineCrossings(w, l.stops, l.loop);
    if (l.crossings !== cost) out.push(`line ${l.id}: holds ${l.crossings} crossings, needs ${cost}`);
  }
  return out;
}
