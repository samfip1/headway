// Building with the keyboard (A11Y-003, design spec §11). Enter on the focused map turns it on. Tab and Shift+Tab
// step through the stations in reading order (rows top to bottom, each left to right). The focused station wears
// the selection ring (`view.selected`) and is read out at once. With a line picked (1–7), Enter adds the station
// to that line's nearer end; on either terminus it closes the loop from the other end. With none picked, Enter
// starts a line and a second Enter elsewhere builds it, and the new line is then picked. X takes the station off
// the picked line, T adds a train to it, C a carriage to its train with the fewest, and I makes the station an
// interchange. Esc turns it off. Every change is the same command a pointer would send. What the sim refuses is
// read out by the announcer (spoken.ts); what can be checked here first is said here.
import { LINE_NAMES } from '@/render/line-styles';
import type { Camera } from '@/render/camera';
import type { View } from '@/render/renderer';
import { DISTRICT_NAMES, stationName } from '@/sim/names';
import type { Command, Id, SimEvent, Station, Vec, World } from '@/sim/types';

/** Stations closer than this in y (world units) read as one row. */
const ROW = 40;

/** Stations in reading order: rows from the top, each from the left. */
export function readingOrder<T extends { pos: Vec }>(list: readonly T[]): T[] {
  const rows: T[][] = [];
  for (const s of [...list].sort((a, b) => a.pos.y - b.pos.y)) {
    const row = rows.at(-1);
    if (row && s.pos.y - row[0]!.pos.y < ROW) row.push(s);
    else rows.push([s]);
  }
  return rows.flatMap((r) => r.sort((a, b) => a.pos.x - b.pos.x));
}

export interface KeyboardRoute {
  /** A key pressed on the focused map; true if it was one of its keys. */
  key(e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'>): boolean;
  /** Each event batch: how the commands it sent went. */
  see(events: readonly SimEvent[]): void;
  /** Off, quietly (the map lost focus). */
  exit(): void;
}

export function keyboardRouteTool(o: {
  world: () => Readonly<World>;
  view: View;
  camera: Camera;
  commit: (cmd: Command) => void;
  /** Picks a line, as the line strip does. */
  pick: (line: Id) => void;
  /** Said at once: the answer to a key just pressed. */
  say: (text: string) => void;
}): KeyboardRoute {
  let on = false;
  let start: Id | null = null; // the first stop of a line being started
  let waiting: { cause: Command['t']; text: string } | null = null; // a line command sent, not yet answered
  const at = { x: 0, y: 0 };

  const w = o.world;
  const station = (id: Id | null) => w().stations.find((s) => s.id === id);
  const name = (s: Station) => stationName(w().seed, s);
  const numbers = (ids: number[]) => ids.join(ids.length === 2 ? ' and ' : ', ');
  const describe = (s: Station) => {
    const on = w()
      .lines.filter((l) => l.stops.includes(s.id))
      .map((l) => l.slot + 1);
    const lines = on.length ? `, line${on.length > 1 ? 's' : ''} ${numbers(on.sort())}` : '';
    return `${name(s)}, ${DISTRICT_NAMES[s.symbol]}${lines}, ${s.waiting.length} waiting`;
  };
  const picked = () => w().lines.find((l) => l.id === o.view.line);
  const lineName = (slot: number) => `line ${slot + 1}, ${LINE_NAMES[slot]}`;
  const send = (cmd: Command, text: string) => {
    waiting = { cause: cmd.t, text };
    o.commit(cmd);
  };

  function focus(s: Station | undefined, before = '') {
    o.view.selected = s?.id ?? null;
    if (!s) return o.say(`${before}No stations yet.`);
    const p = o.camera.worldToScreen(s.pos, at);
    if (p.x < 0 || p.y < 0 || p.x > o.camera.w || p.y > o.camera.h) o.camera.centreOn(s.pos);
    o.say(before + describe(s));
  }

  function step(by: 1 | -1) {
    const order = readingOrder(w().stations);
    const i = order.findIndex((s) => s.id === o.view.selected);
    focus(order[(i + by + order.length) % order.length] ?? order[0]);
  }

  function enter(s: Station) {
    const line = picked();
    if (!line) {
      const first = station(start);
      if (!first || first === s) {
        start = s.id;
        return o.say(`A line from ${name(s)}. Tab to its next station and press Enter.`);
      }
      start = null;
      return send({ t: 'line.create', stops: [first.id, s.id] }, `${name(first)} to ${name(s)}`);
    }
    const [head, tail] = [line.stops[0]!, line.stops.at(-1)!];
    const far = (id: Id) => {
      const p = station(id)!.pos;
      return (p.x - s.pos.x) ** 2 + (p.y - s.pos.y) ** 2;
    };
    const end = s.id === head ? 'tail' : s.id === tail ? 'head' : far(head) <= far(tail) ? 'head' : 'tail';
    send(
      { t: 'line.extend', line: line.id, end, stop: s.id },
      line.stops.length > 2 && (s.id === head || s.id === tail)
        ? `${lineName(line.slot)} is now a loop`
        : `${name(s)} added to ${lineName(line.slot)}`,
    );
  }

  /** What X, T, C and I do, or why they can't. */
  function act(k: string, s: Station) {
    const line = picked();
    const { inv } = w();
    if (k === 'i') {
      if (s.interchange) return o.say(`${name(s)} is an interchange already.`);
      if (!inv.interchanges) return o.say('No interchanges left.');
      o.commit({ t: 'interchange.place', station: s.id });
      return o.say(`${name(s)} is now an interchange.`);
    }
    if (!line) return o.say('Pick a line first: 1 to 7.');
    if (k === 'x') {
      if (!line.stops.includes(s.id)) return o.say(`${name(s)} isn't on ${lineName(line.slot)}.`);
      return send(
        { t: 'line.removeStop', line: line.id, stop: s.id },
        `${name(s)} taken off ${lineName(line.slot)}`,
      );
    }
    if (k === 't') {
      if (!inv.locos) return o.say('No locomotives left.');
      o.commit({ t: 'train.add', line: line.id, near: s.id });
      return o.say(`A train added to ${lineName(line.slot)}.`);
    }
    // c: the train with the fewest carriages, then the fewest riders (a bullet takes none)
    const train = w()
      .trains.filter((t) => t.line === line.id && !t.kind)
      .sort((a, b) => a.cars - b.cars || a.riders.length - b.riders.length)[0];
    if (!train) return o.say(`${lineName(line.slot)} has no trains.`);
    if (!inv.cars) return o.say('No carriages left.');
    o.commit({ t: 'car.add', train: train.id });
    o.say(`A carriage added to a train on ${lineName(line.slot)}.`);
  }

  function exit() {
    on = false;
    start = null;
    o.view.selected = null;
  }

  return {
    key(e) {
      if (e.ctrlKey || e.altKey || e.metaKey) return false;
      if (!on) {
        if (e.key !== 'Enter') return false;
        on = true;
        const order = readingOrder(w().stations);
        focus(
          station(o.view.selected) ?? order[0],
          'Building on the map: Tab moves, Enter adds, Esc stops. ',
        );
        return true;
      }
      const s = station(o.view.selected);
      const k = e.key.toLowerCase();
      const letter = k.length === 1 && 'xtci'.includes(k);
      if (e.key === 'Tab') step(e.shiftKey ? -1 : 1);
      else if (e.key === 'Escape') {
        exit();
        o.say('Stopped building on the map.');
      } else if (!s && (e.key === 'Enter' || letter)) step(1);
      else if (e.key === 'Enter') enter(s!);
      else if (letter) act(k, s!);
      else return false;
      return true;
    },
    see(events) {
      for (const e of events) {
        const sent = waiting;
        if (!sent) return;
        if (e.e === 'rejected' && e.cmd === sent.cause) waiting = null; // the announcer says why
        if (e.e !== 'netChanged' || e.cause !== sent.cause) continue;
        waiting = null;
        if (sent.cause !== 'line.create') return o.say(sent.text);
        const made = w().lines.reduce((a, b) => (b.id > a.id ? b : a)); // the newest
        o.pick(made.id);
        o.say(`Line ${made.slot + 1}, ${LINE_NAMES[made.slot]}, built: ${sent.text}`);
      }
    },
    exit,
  };
}
