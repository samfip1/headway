// Builders and runners for simulation tests (TEST-001). Test files import this module, and test builds load it
// behind the test hook (`?scenario=stress`), so it never reaches the production bundle.
import { COMMON_SYMBOL_WEIGHTS, passengerInterval } from '@/content/balance';
import { CITIES } from '@/content/cities';
import { SYMBOLS } from './city';
import { NEVER, TICKS_PER_WEEK } from './clock';
import { applyCommand } from './commands';
import { placeStation } from './map';
import { rulesFor } from './modes';
import { nextPassengerTick } from './passengers';
import { weighted } from './rng';
import { step } from './step';
import type { CityConfig, Command, Id, ModeRules, SimEvent, Station, Symbol, World } from './types';
import { createWorld } from './world';

/**
 * Rules for a set load: a passenger every `seconds` (±30 %) at each station in week 1, whatever balance.ts says, so a
 * test that needs busy stations doesn't break when the demand curve is tuned (RELEASE-001).
 * @example
 * const w = makeWorld({ rules: demandEvery(2), spawn: true });
 */
export const demandEvery = (seconds: number): Pick<ModeRules, 'demandScale'> => ({
  demandScale: passengerInterval(1) / seconds,
});

/** Classic rules without tides: the default for tests. */
export const testRules: ModeRules = rulesFor('classic', { tides: false });

/**
 * A 1000×600 city with one north–south river at x 560–600, so anything crossing x = 580 needs a crossing.
 * @example
 * const w = makeWorld({ city: { ...fixtureCity(), maxLines: 7 } });
 */
export function fixtureCity(): CityConfig {
  return {
    id: 'fixture',
    name: 'Fixture',
    bounds: { w: 1000, h: 600 },
    center: { x: 400, y: 300 },
    water: [
      [
        { x: 560, y: 0 },
        { x: 600, y: 0 },
        { x: 600, y: 600 },
        { x: 560, y: 600 },
      ],
    ],
    crossingSkin: 'bridge',
    start: { lines: 3, locos: 3, cars: 0, crossings: 2, interchanges: 0 },
    maxLines: 5,
    growth: { r0: 150, rPerWeek: 40 },
  };
}

export interface WorldSpec {
  /** [symbol, x, y]; ids are assigned 1, 2, 3… in this order. */
  stations?: [Symbol, number, number][];
  /** Each line as indexes into `stations`, created through the real `line.create` command. */
  lines?: number[][];
  rules?: Partial<ModeRules>;
  seed?: number;
  city?: CityConfig;
  /** Let new stations and passengers spawn. Off by default, so a scenario stays exactly as built. */
  spawn?: boolean;
}

/**
 * Build a world with fixed stations and lines. Throws if a line can't be created (a broken test setup).
 * @example
 * const w = makeWorld({ stations: [['res', 0, 0], ['off', 200, 0]], lines: [[0, 1]] });
 * const events = run(w, 30);
 */
export function makeWorld(spec: WorldSpec = {}): World {
  const w = createWorld(spec.seed ?? 1, spec.city ?? fixtureCity(), { ...testRules, ...spec.rules });
  if (!spec.spawn) w.nextStationTick = NEVER;
  for (const [symbol, x, y] of spec.stations ?? []) {
    w.stations.push({
      id: w.nextId++,
      pos: { x, y },
      symbol,
      bornTick: 0,
      waiting: [],
      interchange: false,
      crowd: 0,
      nextSpawnTick: spec.spawn ? 0 : NEVER,
    });
  }
  for (const idx of spec.lines ?? []) {
    const stops = idx.map((i) => {
      const s = w.stations[i];
      if (!s) throw new Error(`makeWorld: line uses station index ${i}, but there are ${w.stations.length}`);
      return s.id;
    });
    const ev: SimEvent[] = [];
    applyCommand(w, { t: 'line.create', stops }, ev);
    const rejected = ev.find((e) => e.e === 'rejected');
    if (rejected)
      throw new Error(`makeWorld: line [${idx.join(', ')}] rejected: ${JSON.stringify(rejected)}`);
  }
  return w;
}

/** The reference scenario's size (tech spec §15). */
export const STRESS = { stations: 60, lines: 7, trainsPerLine: 4, passengers: 600 } as const;

/** Passengers waiting or riding. */
export function passengerCount(w: Readonly<World>): number {
  let n = 0;
  for (const s of w.stations) n += s.waiting.length;
  for (const t of w.trains) n += t.riders.length;
  return n;
}

/**
 * The reference scenario (tech spec §15, PERF-002): Verrow in week 7 with 60 stations, 7 lines, 28 trains and
 * about 600 passengers. The sim's own placement puts the stations down, lines and trains go in through commands,
 * and then the world runs until 600 passengers are about. Resources are unlimited and nothing ends the game, so
 * a measurement can run as long as it needs. Throws if a step of the build is refused.
 * @example
 * const w = stressWorld();
 * step(w, [], ev); // one tick at the reference size
 */
export function stressWorld(seed = 1): World {
  const city = { ...CITIES.verrow!, maxLines: STRESS.lines };
  const rules = rulesFor('classic', {
    gameOver: false,
    unlimited: true,
    upgrades: 'none',
    overflow: 'ignore',
    tides: false,
  });
  const w = createWorld(seed, city, rules);
  w.tick = 6 * TICKS_PER_WEEK; // week 7: about when a city reaches 60 stations, and the growth radius spans the map
  w.nextStationTick = NEVER;
  const ev: SimEvent[] = [];
  for (let i = 0; i < STRESS.stations; i++) {
    const symbol = SYMBOLS[i] ?? weighted(w.rng.map, COMMON_SYMBOL_WEIGHTS); // every symbol, so routing does the most
    const pos = placeStation(w, symbol, ev);
    if (!pos) throw new Error(`stressWorld: no room for station ${i + 1}`);
    const s: Station = {
      id: w.nextId++,
      pos,
      symbol,
      bornTick: w.tick,
      waiting: [],
      interchange: false,
      crowd: 0,
      nextSpawnTick: 0,
    };
    s.nextSpawnTick = nextPassengerTick(w, symbol);
    w.stations.push(s);
  }
  w.netVersion++;
  // 4 lines across the city in bands by y and 3 down it in bands by x, so every station is on two lines
  const bands = (across: 'x' | 'y', n: number): Id[][] => {
    const along = across === 'x' ? 'y' : 'x';
    const by = (k: 'x' | 'y') => (a: Station, b: Station) => a.pos[k] - b.pos[k] || a.id - b.id;
    const sorted = [...w.stations].sort(by(across));
    const size = sorted.length / n;
    return Array.from({ length: n }, (_, i) =>
      sorted
        .slice(i * size, (i + 1) * size)
        .sort(by(along))
        .map((s) => s.id),
    );
  };
  const apply = (cmd: Command) => {
    applyCommand(w, cmd, ev);
    const rejected = ev.find((e) => e.e === 'rejected');
    if (rejected)
      throw new Error(`stressWorld: ${JSON.stringify(cmd)} rejected: ${JSON.stringify(rejected)}`);
  };
  for (const stops of [...bands('y', 4), ...bands('x', 3)]) apply({ t: 'line.create', stops }); // each brings a train
  for (const line of w.lines)
    for (let k = 1; k < STRESS.trainsPerLine; k++)
      apply({
        t: 'train.add',
        line: line.id,
        near: line.stops[Math.floor((k * line.stops.length) / STRESS.trainsPerLine)]!,
      });
  until(w, (w) => passengerCount(w) >= STRESS.passengers, 60 * TICKS_PER_WEEK);
  return w;
}

/**
 * Step n times, applying `cmdsByTick[t]` on the step that starts at tick t. Returns every event.
 * A world that is not 'running' does not advance (see `step`).
 * @example
 * const ev = run(w, 60, { 10: [{ t: 'line.delete', line: 4 }] });
 */
export function run(w: World, ticks: number, cmdsByTick: Record<number, Command[]> = {}): SimEvent[] {
  const ev: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) step(w, cmdsByTick[w.tick] ?? [], ev);
  return ev;
}

/**
 * Step until `done(world)` holds; throws after `maxTicks` so a stuck scenario fails instead of hanging.
 * @example
 * const { ticks } = until(w, (w) => w.stations.length > 3, 30 * 60);
 */
export function until(
  w: World,
  done: (w: World) => boolean,
  maxTicks: number,
): { ticks: number; events: SimEvent[] } {
  const events: SimEvent[] = [];
  for (let ticks = 0; ticks < maxTicks; ticks++) {
    if (done(w)) return { ticks, events };
    step(w, [], events);
  }
  if (done(w)) return { ticks: maxTicks, events };
  throw new Error(`until: condition not met within ${maxTicks} ticks (world tick ${w.tick})`);
}
