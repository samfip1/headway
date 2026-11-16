// Timeline markers (REPLAY-005, tech spec §12): what happened in a replay and when, read from the events of the
// pass that runs it through. Stations opening, line edits (those within 2 s of each other fold into one), the weekly
// picks, overcrowding starting, and the end. Each marker says what happened in a sentence and names what it's about,
// so a click can show it. Near the end, the failing station's queue is sampled for the Breakdown panel.
import { secondsToTicks } from '@/sim/clock';
import { stationName } from '@/sim/names';
import { capacityOf } from '@/sim/queues';
import type { Command, Id, OfferKind, SimEvent, World } from '@/sim/types';
import type { ReplayFile } from './format';
import { firstAt } from './runner';

export type MarkerKind = 'station' | 'edit' | 'upgrade' | 'crowd' | 'over';

export interface Marker {
  kind: MarkerKind;
  /** The first tick at which it has happened. */
  tick: number;
  text: string;
  /** Line edits folded into this one after the first. */
  more: number;
  station?: Id;
  line?: Id;
}

/** The Breakdown chapter: the last 2 minutes of game time (tech spec §12). */
export const BREAKDOWN_TICKS = secondsToTicks(120);
const FOLD_TICKS = secondsToTicks(2);
const SAMPLE_TICKS = secondsToTicks(1);
/** Over this many markers, line edits are left off the timeline (REPLAY-005). */
export const MAX_MARKERS = 200;

const PICKS: Record<OfferKind, string> = {
  line: 'a new line',
  car: 'a carriage',
  interchange: 'an interchange',
  crossings: 'crossings',
};

type LineCommand = Extract<Command, { t: `line.${string}` }> | Extract<Command, { t: 'interchange.place' }>;

export class MarkerLog {
  readonly markers: Marker[] = [];
  /** The failing station's waiting passengers and what it holds, a sample a second, over the Breakdown chapter. */
  readonly queue: { tick: number; waiting: number; capacity: number }[] = [];
  /** The furthest tick taken in: a seek back and forward again adds nothing twice. */
  private reached = -1;
  /** Each line's slot as last seen, to name a line in the tick it's taken down. */
  private slots = new Map<Id, number>();

  constructor(private readonly file: ReplayFile) {}

  /** Hand it each tick a pass reaches, with the events of the step that got there (runReplay's `onTick`). */
  readonly onTick = (w: Readonly<World>, events: readonly SimEvent[]): void => {
    if (w.tick <= this.reached) return;
    this.reached = w.tick;
    const name = (id: Id) => {
      const s = w.stations.find((x) => x.id === id);
      return s ? stationName(this.file.seed, s) : 'a station';
    };
    const add = (m: Omit<Marker, 'tick' | 'more'>) => this.markers.push({ ...m, tick: w.tick, more: 0 });
    this.edits(w, events, name);
    for (const e of events)
      if (e.e === 'stationSpawned')
        add({ kind: 'station', text: `New station, ${name(e.station)}`, station: e.station });
      else if (e.e === 'upgradeApplied')
        add({
          kind: 'upgrade',
          text: `Weekly pick: ${e.kind === 'crossings' ? (w.city.crossingSkin === 'bridge' ? 'bridges' : 'tunnels') : PICKS[e.kind]}`,
        });
      else if (e.e === 'crowdStart')
        add({ kind: 'crowd', text: `${name(e.station)} began to overcrowd`, station: e.station });
      else if (e.e === 'gameOver')
        add({
          kind: 'over',
          text:
            e.result === 'won'
              ? 'Challenge complete'
              : e.result === 'outOfTime'
                ? 'Out of time'
                : e.station === null
                  ? "The network couldn't cope"
                  : `${name(e.station)} couldn't cope`,
          ...(e.station !== null && { station: e.station }),
        });
    const { cause, ticks } = this.file.summary;
    if (
      cause !== null &&
      w.tick >= ticks - BREAKDOWN_TICKS &&
      (w.tick % SAMPLE_TICKS === 0 || w.tick === ticks)
    ) {
      const s = w.stations.find((x) => x.id === cause);
      if (s) this.queue.push({ tick: w.tick, waiting: s.waiting.length, capacity: capacityOf(s) });
    }
    for (const l of w.lines) this.slots.set(l.id, l.slot);
  };

  /**
   * A marker for each line edit the last step accepted. The step ran the commands logged at the tick before; each
   * line command ends in one netChanged or one rejected event of its own type, in order, so taking the next outcome
   * of the same type pairs every command with its own.
   */
  private edits(w: Readonly<World>, events: readonly SimEvent[], name: (id: Id) => string) {
    const { log } = this.file;
    const used = new Set<number>();
    for (let i = firstAt(log, w.tick - 1); log[i]?.tick === w.tick - 1; i++) {
      const cmd = log[i]!.cmd;
      if (!cmd.t.startsWith('line.') && cmd.t !== 'interchange.place') continue;
      const o = events.findIndex(
        (e, j) =>
          !used.has(j) &&
          ((e.e === 'netChanged' && e.cause === cmd.t) || (e.e === 'rejected' && e.cmd === cmd.t)),
      );
      if (o < 0) continue;
      used.add(o);
      if (events[o]!.e === 'rejected') continue;
      const m = this.describe(w, cmd as LineCommand, name);
      const last = this.markers.at(-1);
      if (last?.kind === 'edit' && w.tick - last.tick <= FOLD_TICKS) last.more++;
      else this.markers.push({ kind: 'edit', tick: w.tick, more: 0, ...m });
    }
  }

  private describe(w: Readonly<World>, cmd: LineCommand, name: (id: Id) => string) {
    if (cmd.t === 'interchange.place')
      return { text: `Interchange at ${name(cmd.station)}`, station: cmd.station };
    // A new line is the one whose id wasn't seen before
    const id = cmd.t === 'line.create' ? w.lines.find((l) => !this.slots.has(l.id))?.id : cmd.line;
    const slot =
      id === undefined ? undefined : (w.lines.find((l) => l.id === id)?.slot ?? this.slots.get(id));
    if (cmd.t === 'line.create' && id !== undefined) this.slots.set(id, slot!);
    const n = slot === undefined ? 'A line' : `Line ${slot + 1}`;
    const line = id === undefined || cmd.t === 'line.delete' ? {} : { line: id };
    switch (cmd.t) {
      case 'line.create':
        return { text: `${n} opened`, ...line };
      case 'line.extend':
        return { text: `${n} extended to ${name(cmd.stop)}`, station: cmd.stop, ...line };
      case 'line.insert':
        return { text: `${n} now stops at ${name(cmd.stop)}`, station: cmd.stop, ...line };
      case 'line.removeStop':
        return { text: `${n} no longer stops at ${name(cmd.stop)}`, station: cmd.stop, ...line };
      case 'line.truncate':
        return { text: `${n} cut back`, ...line };
      case 'line.delete':
        return { text: `${n} taken down` };
      case 'line.replaceStops':
        return { text: `${n} redrawn`, ...line };
    }
  }
}

/** The markers the timeline shows: without line edits when there would be too many. */
export const shown = (markers: readonly Marker[]): readonly Marker[] =>
  markers.length > MAX_MARKERS ? markers.filter((m) => m.kind !== 'edit') : markers;
