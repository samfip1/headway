// Simulation data model (tech spec §5–6). Everything here is plain JSON-safe data:
// no classes, functions, Map, Set or Date, so saving is JSON.stringify and snapshots are structuredClone.

export type Id = number; // allocated from world.nextId, never reused
export type Symbol = 'res' | 'off' | 'ret' | 'hos' | 'uni' | 'sta' | 'air' | 'prk' | 'hbr';
export type Vec = { x: number; y: number }; // world units; maps are ~1600×1000

export interface RngState {
  a: number;
  b: number;
  c: number;
  d: number;
} // sfc32
export interface Passenger {
  id: Id;
  dest: Symbol;
  origin: Id;
  bornTick: number;
  boardTick?: number; // when it last boarded: the anti-ping-pong rule (ROUTE-004)
}

export interface Station {
  id: Id;
  pos: Vec;
  symbol: Symbol;
  bornTick: number;
  waiting: Passenger[]; // FIFO
  interchange: boolean;
  crowd: number; // overcrowding timer 0..1
  warned?: number; // crowd warnings fired since the timer was last below CROWD_WARN_REARM (PROG-004)
  nextSpawnTick: number; // from rng.demand
}

export interface Line {
  id: Id;
  slot: number; // 0..6 → colour, pattern, numeral
  stops: Id[]; // ordered station ids; loop ⇒ last connects to first
  loop: boolean;
  crossings: number; // currently consumed
}

export interface Train {
  id: Id;
  line: Id | null; // null ⇒ shunting or returning to the depot
  dist: number; // distance along the whole drawn line from stop 0 (world units); the next stop is derived
  dir: 1 | -1;
  speed: number;
  dwell: number; // seconds remaining at the station
  cars: number; // carriages (0..n); a bullet has none
  kind?: 'bullet'; // absent ⇒ standard (TRAIN-006)
  riders: Passenger[];
  prev: Vec; // position before the last tick, for render interpolation only
  // After an edit took its track away (TRAIN-004): the old track to finish along, as flat x,y pairs (`dist` then
  // runs along it), and the station it ends at. Cleared on arrival.
  detour?: number[];
  to?: Id;
  rejoin?: Id; // while shunting (line null): the line to re-enter; absent ⇒ back to the depot
  pending?: { kind: 'remove' } | { kind: 'move'; line: Id; near: Id }; // done at the next stop (TRAIN-005)
}

export interface Inventory {
  lines: number;
  locos: number;
  cars: number;
  crossings: number;
  interchanges: number;
}
export type ResourceKind = keyof Inventory;
/** Available counts plus everything ever owned. Invariant: available + in use = owned (RES-001). */
export interface Holdings extends Inventory {
  owned: Inventory;
}

export type OfferKind = 'line' | 'car' | 'interchange' | 'crossings';
export interface UpgradeOffer {
  options: [OfferKind, OfferKind];
} // `upgrade.choose` picks index 0 or 1

// V1 challenge objectives. A cap on lines is `ModeRules.lineCap`, not an objective.
export type ObjectiveSpec =
  | { kind: 'deliver'; n: number; withinWeeks?: number }
  | { kind: 'survive'; weeks: number }
  | { kind: 'calmInterchanges'; minutes: number }; // every interchange stays below capacity

export interface ModeRules {
  gameOver: boolean;
  unlimited: boolean;
  upgrades: 'weekly' | 'ridership' | 'none';
  overflow: 'timer' | 'giveUp' | 'ignore';
  tides: boolean;
  editableMap: boolean;
  demandScale: number;
  lineCap?: number;
  objective?: ObjectiveSpec;
  startCrossings?: number; // crossings in hand at the start, in place of the city's (DAILY-001)
  interchangeRemovable?: boolean; // interchange.remove is allowed (Zen, MODE-002)
  maxSpeed?: number; // the fastest the speed control goes; 4 when absent (Zen: 8)
  lockLines?: boolean; // reserved, Extreme-style: existing lines can't be edited (LINE-001 rejects with 'locked')
}

// Counters (PROG-005). Per-entity records are keyed by id and kept after the entity is removed.
export interface StationStats {
  spawned: number;
  delivered: number;
  peakWaiting: number;
  crowdSeconds: number;
}
export interface LineStats {
  riders: number;
  deliveries: number;
  distance: number;
}
export interface WeekSnapshot {
  delivered: number;
  waiting: number;
  lines: number;
  trains: number;
}
export interface Stats {
  delivered: number;
  spawned: number;
  lost: number;
  transfers: number;
  stations: Record<Id, StationStats>;
  lines: Record<Id, LineStats>;
  weekly: WeekSnapshot[];
}

/** How a challenge ended, when its objective decided it (DAILY-002). */
export type RunResult = 'won' | 'outOfTime';

// Everything the game-over screen shows that the simulation knows (PROG-006).
export interface GameOverSummary {
  score: number; // = stats.delivered
  ticks: number; // run duration
  cause: Id | null; // station whose timer filled
  result?: RunResult; // a challenge's: met, or out of time (DAILY-002)
  busiest: Id[]; // top 3 stations by deliveries + spawns
  topLines: { line: Id; share: number }[]; // top 3 by riders, share 0..1
  weekly: WeekSnapshot[];
}

export interface World {
  v: 1;
  seed: number;
  cityId: string;
  city: CityConfig; // the map itself (immutable copy): systems read bounds, water and growth here
  rules: ModeRules;
  tick: number;
  status: 'running' | 'awaitingUpgrade' | 'over' | 'won'; // 'won': a challenge's objective was met (DAILY-002)
  rng: { map: RngState; demand: RngState; offers: RngState };
  stations: Station[];
  lines: Line[];
  trains: Train[];
  inv: Holdings;
  offer: UpgradeOffer | null; // inv: change only through sim/inventory.ts
  nextStationTick: number;
  netVersion: number;
  nextId: Id;
  stats: Stats;
  over: GameOverSummary | null;
  zenDemand?: number; // Zen's passenger slider, times rules.demandScale; absent is 1 (MODE-002)
  calm?: number; // objective calmInterchanges: ticks with an interchange and none over capacity, unbroken (DAILY-002)
  ridership?: { next: number; gap: number }; // rules.upgrades 'ridership': the delivered count of the next offer, and the gap to it (MODE-003)
  presetNext?: number; // a city with preset stations: how many of them have appeared (CITY-002); absent is 0
}

// Commute Tides (TIDES-001, product spec §8.1). The day's five parts, and on Saturday and Sunday the daytime (am, mid,
// pm) is the `weekend` row instead.
export type TidePhase = 'dawn' | 'am' | 'mid' | 'pm' | 'night';
export type TideRow = TidePhase | 'weekend';
/** A factor for each symbol named in `by`, and `others` for the rest; 1 when absent. */
export interface TideFactors {
  others?: number;
  by?: Partial<Record<Symbol, number>>;
}
/** How many passengers each district sends (`spawn`), and how strongly each draws them (`dest`), by row. */
export interface TideTable {
  spawn: Record<TideRow, TideFactors>;
  dest: Record<TideRow, TideFactors>;
}

// Static city data (src/content/cities/*.ts), validated by MAP-001.
export interface CityConfig {
  id: string;
  name: string;
  bounds: { w: number; h: number }; // the world spans (0,0)–(w,h)
  center: Vec; // growth centre
  water: Vec[][]; // polygons
  crossingSkin: 'bridge' | 'tunnel';
  start: Inventory;
  maxLines: number;
  growth: { r0: number; rPerWeek: number };
  landmarkZones?: Partial<Record<Symbol, Vec[]>>;
  /** Stations placed by hand, in the order they appear (CITY-002). With them the map spawns these and no others. */
  stations?: PresetStation[];
  landmarkChance?: number; // chance a week's first spawn is a new landmark (MAP-004); LANDMARK_CHANCE_PER_WEEK when absent
  difficulty?: number; // scales station and passenger rates (PROG-002); 1 when absent
  spacing?: number; // the least distance between stations (CITY-004); MIN_STATION_SPACING when absent
  tides?: TideTable; // its commute (TIDES-001); the default table when absent
  tideStrength?: number; // how strong the tides run, 0 (none) to TIDE_STRENGTH_MAX (CITY-004); 1 when absent
  // Presentation only; the simulation never reads these (MAP-003, D-50).
  tagline?: string;
  accent?: string; // names a tokens.css colour, --city-<accent>, that tints the map (CANVAS-004)
  ambient?: AmbientSpec;
  /** What opens the city in City Select: one game delivering `n`, or a run of `weeks`, in any city (PERSIST-004).
   *  Absent: open from the start. */
  unlock?: { kind: 'deliver'; n: number } | { kind: 'survive'; weeks: number };
}

/** A station placed in the City Creator: the first three open the game, and each one after waits for its week. */
export interface PresetStation {
  pos: Vec;
  symbol: Symbol;
  week: number;
}

/** The city's sound bed (SOUND-003): its colour layer over the hum, and the hum's pitch. */
export interface AmbientSpec {
  layer: (typeof AMBIENT_LAYERS)[number];
  /** The hum's low-pass at midday, Hz: lower sounds further off. AMBIENT_HUM.default when absent. */
  hum?: number;
}
export const AMBIENT_LAYERS = ['water', 'harbour', 'rapids', 'wind'] as const;
export const AMBIENT_HUM = { min: 80, max: 600, default: 240 } as const;

// Player actions (tech spec §6). The only way state changes.
export type Command =
  | { t: 'line.create'; stops: Id[] }
  | { t: 'line.extend'; line: Id; end: 'head' | 'tail'; stop: Id } // also closes a loop if stop is the other terminus
  | { t: 'line.insert'; line: Id; after: number; stop: Id }
  | { t: 'line.removeStop'; line: Id; stop: Id }
  | { t: 'line.truncate'; line: Id; end: 'head' | 'tail' } // drag the tab back
  | { t: 'line.delete'; line: Id }
  | { t: 'line.replaceStops'; line: Id; stops: Id[]; loop: boolean } // one drag that is several edits at once (INPUT-004)
  | { t: 'train.add'; line: Id; near: Id }
  | { t: 'train.move'; train: Id; line: Id; near: Id }
  | { t: 'train.remove'; train: Id }
  | { t: 'train.kind'; train: Id; kind: 'standard' | 'bullet' } // TRAIN-006
  | { t: 'car.add'; train: Id }
  | { t: 'car.remove'; train: Id }
  | { t: 'interchange.place'; station: Id }
  | { t: 'interchange.remove'; station: Id } // rules.interchangeRemovable only (Zen, MODE-002)
  | { t: 'upgrade.choose'; pick: 0 | 1 }
  | { t: 'zen.station'; op: 'add' | 'move' | 'remove'; id?: Id; pos?: Vec; symbol?: Symbol } // rules.editableMap only
  | { t: 'zen.demand'; scale: number }
  | { t: 'run.end' }; // only where the run can't be lost (Endless, MODE-003)

export type RejectReason =
  | 'noLineSlot'
  | 'noCrossing'
  | 'noLoco'
  | 'noCar'
  | 'noInterchange'
  | 'duplicateStop'
  | 'tooShort'
  | 'unknownId'
  | 'locked'
  | 'tooFull' // car.remove: the riders would not fit (TRAIN-005)
  | 'noRoom' // zen.station: water, the edge or another station is too close (MODE-002)
  | 'inUse' // zen.station remove: a line stops there, or a train is on its way
  | 'notAllowed';

export type SimEvent = { tick: number } & (
  | { e: 'stationSpawned'; station: Id }
  | { e: 'delivered'; station: Id; n: number; line: Id }
  | { e: 'boarded'; train: Id; station: Id; n: number } // they are the last n of train.riders
  | { e: 'alighted'; train: Id; station: Id; n: number } // to wait or change: put at the front of station.waiting
  | { e: 'trainArrived'; train: Id; station: Id }
  | { e: 'trainDeparted'; train: Id; station: Id }
  | { e: 'netChanged'; cause: Command['t'] }
  | { e: 'crowdWarn'; station: Id; level: 0.5 | 0.8 }
  | { e: 'crowdStart' | 'crowdEnd'; station: Id }
  | { e: 'weekEnded'; week: number; offer: UpgradeOffer }
  | { e: 'offerEarned'; delivered: number; offer: UpgradeOffer } // rules.upgrades 'ridership' (MODE-003)
  | { e: 'gaveUp'; station: Id; n: number } // rules.overflow 'giveUp': n passengers left the station
  | { e: 'upgradeApplied'; kind: OfferKind }
  | { e: 'rejected'; cmd: Command['t']; reason: RejectReason }
  | { e: 'gameOver'; station: Id | null; result?: RunResult } // also a challenge won: the run is over either way
  | { e: 'spawnSkipped'; symbol: Symbol } // debug: no room for a station this time (STATION-001)
);
