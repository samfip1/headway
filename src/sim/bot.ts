// The greedy bot (TEST-003): it plays only through Commands, sent one at a time with applyCommand (what step does
// first), so each decision sees the one before it. No randomness: a seed always plays out the same way. The balance
// harness (scripts/bot.ts) runs it for whole games, and City Select (render/preview.ts) for its week-5 previews.
import { applyCommand, previewEdit } from './commands';
import { lineSlotFree } from './lines';
import { runEnded } from './progression';
import { step } from './step';
import type { Command, Id, Line, OfferKind, SimEvent, Station, World } from './types';

const THINK_EVERY = 15; // ticks: the bot looks at the map twice a second
const MAX_COMMANDS_PER_THINK = 20;
/** Upgrades in the order the bot takes them. */
export const PREFERENCE: readonly OfferKind[] = ['car', 'interchange', 'line', 'crossings'];

type LineCommand = Parameters<typeof previewEdit>[1];
type ById = Map<Id, Station>;

const dist2 = (a: Station, b: Station) => {
  const dx = a.pos.x - b.pos.x;
  const dy = a.pos.y - b.pos.y;
  return dx * dx + dy * dy;
};
const waiting = (ids: readonly Id[], byId: ById) =>
  ids.reduce((n, id) => n + byId.get(id)!.waiting.length, 0);
/** The first station with the longest queue. */
const mostWaiting = (list: readonly Station[]) =>
  list.reduce<Station | undefined>((a, s) => (!a || s.waiting.length > a.waiting.length ? s : a), undefined);

/** A new line to the nearest station while one is free, else an extension from the nearest line end that fits. */
function connect(w: World, s: Station, byId: ById): Command | null {
  const tries: LineCommand[] = [];
  if (lineSlotFree(w)) {
    const near = w.stations
      .filter((o) => o.id !== s.id)
      .reduce<Station | undefined>((a, o) => (!a || dist2(o, s) < dist2(a, s) ? o : a), undefined);
    if (near) tries.push({ t: 'line.create', stops: [near.id, s.id] });
  }
  const ends = w.lines
    .filter((l) => !l.loop)
    .flatMap((l) => [
      { line: l.id, end: 'head' as const, at: byId.get(l.stops[0]!)! },
      { line: l.id, end: 'tail' as const, at: byId.get(l.stops.at(-1)!)! },
    ])
    .sort((a, b) => dist2(a.at, s) - dist2(b.at, s) || a.line - b.line);
  for (const e of ends) tries.push({ t: 'line.extend', line: e.line, end: e.end, stop: s.id });
  return tries.find((c) => previewEdit(w, c).ok) ?? null; // a dry run, so the bot rarely sends a refused edit
}

/** The line with the most passengers waiting at its stops per train (plus one, so a line without trains counts). */
function busiestLine(w: World, byId: ById): Line | undefined {
  let best: Line | undefined;
  let bestScore = -1;
  for (const l of w.lines) {
    const trains = w.trains.filter((t) => t.line === l.id).length;
    const score = waiting(l.stops, byId) / (trains + 1);
    if (score > bestScore) [best, bestScore] = [l, score];
  }
  return best;
}

const stuck = new WeakMap<World, string>(); // the state in which no unconnected station could be connected

/** The bot's next command, or null when it has nothing to do. */
export function decide(w: World): Command | null {
  if (w.offer) {
    const [a, b] = w.offer.options;
    return { t: 'upgrade.choose', pick: PREFERENCE.indexOf(a) <= PREFERENCE.indexOf(b) ? 0 : 1 };
  }
  const byId: ById = new Map(w.stations.map((s) => [s.id, s]));
  const onLine = new Set(w.lines.flatMap((l) => l.stops));
  // Whether a station can be connected depends only on these, so a pass that found nothing isn't repeated until
  // one changes. Without this, retrying the crossing geometry is most of a long game's run time.
  const key = `${w.netVersion}/${w.stations.length}/${w.inv.lines}/${w.inv.crossings}`;
  if (stuck.get(w) !== key) {
    for (const s of w.stations) {
      if (onLine.has(s.id)) continue;
      const cmd = connect(w, s, byId);
      if (cmd) return cmd;
    }
    stuck.set(w, key);
  }
  const line = busiestLine(w, byId);
  if (!line) return null;
  // A locomotive is kept back for each line still to build, or the next line would start without a train.
  if (w.inv.locos > (lineSlotFree(w) ? w.inv.lines : 0))
    return { t: 'train.add', line: line.id, near: mostWaiting(line.stops.map((id) => byId.get(id)!))!.id };
  if (w.inv.cars > 0) {
    const onBusiest = w.trains.filter((t) => t.line === line.id);
    const train = (onBusiest.length ? onBusiest : w.trains).reduce<World['trains'][number] | undefined>(
      (a, t) => (!a || t.cars < a.cars ? t : a),
      undefined,
    );
    if (train) return { t: 'car.add', train: train.id };
  }
  if (w.inv.interchanges > 0) {
    const s = mostWaiting(w.stations.filter((x) => onLine.has(x.id) && !x.interchange));
    if (s) return { t: 'interchange.place', station: s.id };
  }
  return null;
}

/**
 * Plays `w` up to `end` ticks or game over, thinking twice a second. Counts the commands sent and refused, and
 * appends each one to `log` when given (the menu demo is recorded this way: `simulate.ts --demo`).
 */
export function playUntil(
  w: World,
  end: number,
  log?: { tick: number; cmd: Command }[],
): { sent: number; rejected: number } {
  const ev: SimEvent[] = [];
  let sent = 0;
  let rejected = 0;
  while (!runEnded(w) && w.tick < end) {
    if (w.tick % THINK_EVERY === 0 || w.offer) {
      for (let i = 0; i < MAX_COMMANDS_PER_THINK; i++) {
        const cmd = decide(w);
        if (!cmd) break;
        ev.length = 0;
        applyCommand(w, cmd, ev);
        log?.push({ tick: w.tick, cmd });
        sent++;
        if (ev.some((e) => e.e === 'rejected')) {
          rejected++;
          break; // try again next think, not in a loop
        }
      }
    }
    ev.length = 0;
    step(w, [], ev);
  }
  return { sent, rejected };
}
