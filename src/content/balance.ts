// Every tunable gameplay number lives here. Times are in seconds of game time, distances in world units.
// Source tags:  [V] verified behaviour of the reference game (product spec §4)
//               [C] community-reported, unverified: DESIGN-001 checks these by playing
//               [T] our own tuning: TEST-003's harness and playtests adjust these
import type { OfferKind, TideTable } from '@/sim/types';

// ── Time (tech spec §4, §7.9) ──
export const TICK_HZ = 30; // [T] fixed simulation rate
export const DT = 1 / TICK_HZ; // seconds per tick
export const DAY_SECONDS = 20; // [T]
export const DAYS_PER_WEEK = 7; // [T]

// ── Station placement and growth (§7.2) ──
export const PLACEMENT_ATTEMPTS = 40; // [T] random samples per spawn before widening the radius
export const RADIUS_EXPANSION = 1.15; // [T] radius multiplier when attempts run out
export const MAX_RADIUS_EXPANSIONS = 3; // [T] after this the spawn is skipped
export const MIN_STATION_SPACING = 70; // [T] a city's `spacing` replaces it (CITY-004)
/** The spacing a custom map may set (CITY-004). Wider than 120 and the opening three may not fit within r0. */
export const STATION_SPACING_RANGE = { min: 50, max: 120 } as const; // [T]
export const FIRST_STATIONS_SPACING = 2; // [T] × MIN_STATION_SPACING between the opening three
export const FIRST_STATIONS_RETRIES = 10; // [T] fresh starts for the opening three before the city counts as broken
export const BOUNDS_MARGIN = 40; // [T] new stations keep this far inside the city bounds
export const STATION_INTERVAL = { base: 36, perWeek: 1.6, min: 8 }; // [T] max(min, base − perWeek·week); growth itself is [C]. base set by RELEASE-001
export const STATION_INTERVAL_JITTER = 0.2; // [T] ±20 %
/**
 * Seconds between new stations in `week` (PROG-002): max(min, base − perWeek·week), before city difficulty.
 * Weeks 1–15: 34.4 32.8 31.2 29.6 28.0 26.4 24.8 23.2 21.6 20.0 18.4 16.8 15.2 13.6 12.0
 */
export const stationInterval = (week: number): number =>
  Math.max(STATION_INTERVAL.min, STATION_INTERVAL.base - STATION_INTERVAL.perWeek * week);
export const STATION_CAP = 60; // [T] no new stations once a city has this many
export const COMMON_SYMBOL_WEIGHTS = { res: 0.55, off: 0.25, ret: 0.2 }; // [T]
export const LANDMARK_UNLOCK_WEEK = 2; // [T] landmarks arriving later and rarer is [C]
export const LANDMARK_CHANCE_PER_WEEK = 0.3; // [T] chance the next spawn is an unused landmark

// ── Geometry (§7.3–7.4) ──
export const GEOMETRY_EPSILON = 1e-9; // [T] tolerance for orient() in crossing tests
export const CORRIDOR_OFFSET = 8; // [T] gap between parallel lines sharing a station pair

// ── Routing (§7.5) ──
export const RIDE_COST = 1; // [T] per stop
export const TRANSFER_PENALTY = 3; // [T] per line change

// ── Trains (§7.6–7.7) ──
export const TRAIN_CRUISE_SPEED = 85; // [T] per second at 1×
export const TRAIN_ACCEL = 110; // [T] per second², also used for braking
export const DWELL_BASE = 0.35; // [T]
export const DWELL_PER_PASSENGER = 0.12; // [T] per rider boarding or alighting
export const NEW_TRAIN_DWELL = 0.5; // [T] seconds a newly placed train waits before setting off
export const INTERCHANGE_DWELL_FACTOR = 0.5; // [C] interchanges load twice as fast
export const SHUNT_SECONDS = 1; // [T] re-entry delay for a train whose stop was removed
export const LOCO_CAPACITY = 6; // [C]
export const CAR_CAPACITY = 6; // [C] each carriage adds this many
/** Bullet trains (TRAIN-006): a locomotive's seats and no carriages, for this speed. It takes a carriage to run. */
export const BULLET_CRUISE_SPEED = 150; // [T] per second at 1×
export const BULLET_ACCEL = 170; // [T] per second², also used for braking

// ── Demand and crowding (§7.8) ──
// Per-station passenger interval: max(min, base·decay^week) / (difficulty · demandScale), run in tide time (passengers.ts).
export const PASSENGER_INTERVAL = { base: 34, decay: 0.92, min: 2.2 }; // [T] base set by RELEASE-001 (docs/balance-log.md)
export const PASSENGER_INTERVAL_JITTER = 0.3; // [T] ±30 %
const DECAY_WEEKS = 60; // past the floor long before this (week 33)
const DECAY: number[] = [1];
for (let w = 1; w <= DECAY_WEEKS; w++) DECAY.push(DECAY[w - 1]! * PASSENGER_INTERVAL.decay); // decay^week, no Math.pow
/**
 * Seconds between passengers at one station in `week` (PROG-002): max(min, base·decay^week), before city
 * difficulty, demandScale and tides. Weeks 1–15:
 * 31.28 28.78 26.48 24.36 22.41 20.62 18.97 17.45 16.05 14.77 13.59 12.50 11.50 10.58 9.73
 */
export const passengerInterval = (week: number): number =>
  Math.max(
    PASSENGER_INTERVAL.min,
    PASSENGER_INTERVAL.base * DECAY[Math.min(Math.max(week, 0), DECAY_WEEKS)]!,
  );
export const LANDMARK_DEST_WEIGHT = 0.6; // [T] how often passengers head for each landmark; common symbols weigh √(stations of that symbol)
export const STATION_CAPACITY = 6; // [V] "typically six"
export const INTERCHANGE_CAPACITY = 18; // [C] ×3
export const CROWD_FILL_SECONDS = 45; // [T] timer 0 → 1 while over capacity (the mechanic is [V])
export const CROWD_DRAIN_SECONDS = 90; // [T] timer 1 → 0 once relieved
export const CROWD_WARN_LEVELS = [0.5, 0.8] as const; // [T]
export const CROWD_WARN_REARM = 0.4; // [T] warnings fire again after dropping below this
export const GIVE_UP_CROWD_RESET = 0.5; // [T] Endless: timer value after the excess passengers leave

// ── Commute Tides (§7.10, product spec §8.1) ──
/** Where each part of the day starts, in % of the day: dawn, morning rush, midday, evening rush, night. [V] */
export const TIDE_PHASE_STARTS = [0, 15, 35, 60, 80] as const;
/** The default commute; a city may bring its own (Port Calla). Spawn rows are the spec's; the "favoured" pulls are [T]. */
export const DEFAULT_TIDES: TideTable = {
  spawn: {
    dawn: { others: 0.5 }, // [T] "few passengers"
    am: { by: { res: 2.2 } }, // [V]
    mid: {}, // [V] office and retail ×1.0
    pm: { by: { off: 2.2 } }, // [V]
    night: { others: 0.5 }, // [V]
    weekend: {}, // [V] no rushes
  },
  dest: {
    dawn: {}, // mixed
    am: { by: { off: 2, ret: 1.5 } }, // [T]
    mid: { by: { ret: 1.5 } }, // [T]
    pm: { by: { res: 2.5 } }, // [T] "strongly"
    night: { by: { sta: 2, air: 2 } }, // [T]
    weekend: { by: { ret: 1.8, prk: 2, sta: 2 } }, // [T]
  },
};
/** A city's `tideStrength` scales every factor's distance from 1 (CITY-004): 0 is no tides, 2 doubles them. */
export const TIDE_STRENGTH_MAX = 2; // [T]

// ── Weekly progression (§7.9) ──
export const WEEKLY_FREE_LOCOS = 1; // [C]
export const OFFER_DRAWS_PER_WEEK = 4; // [T] always this many draws, so the offers stream never shifts
export const OFFER_AMOUNTS = { line: 1, car: 1, interchange: 1, crossings: 2 } satisfies Record<
  OfferKind,
  number
>; // [C]
/** Endless (MODE-003): the first upgrade after this many deliveries, and each gap after it this much longer. */
export const RIDERSHIP_OFFERS = { first: 150, growth: 1.1 } as const; // [T]
/** Real seconds before the upgrade choice takes card 1, when the player has switched that on (UI-016, D-93). */
export const UPGRADE_AUTO_PICK_S = 10; // [T]

// ── Metro Pulse (PULSE-001): what the overlay measures. The simulation never reads these ──
export const PULSE_SAMPLE_S = 0.5; // [T] game seconds between samples (2 Hz)
export const PULSE_WINDOW_S = 60; // [T] time constant of the rolling averages
export const PULSE_GRID = { w: 64, h: 40 }; // [T] spawn-density cells across the city bounds
export const PULSE_UNDERUSED = { load: 0.15, seconds: 60 }; // [T] a line this empty for this long is underused
export const PULSE_HYSTERESIS = 0.1; // [T] a ranking changes only when the challenger leads by this much
export const PULSE_WAIT_FULL_S = 60; // [T] a mean wait this long fills a station's wait arc (PULSE-003)
// [T] the week each Pulse layer opens (PULSE-005, product spec F1); waiting counts are there from week 1
export const PULSE_UNLOCK_WEEK = { load: 3, heat: 5, flows: 5 } as const;

// ── Canvas motion (design spec §7, UI-022). Real seconds; the simulation never reads these. The DOM's durations are
// in tokens.css. These live here because a channel takes its rate when it is made, before the theme is read (D-141).
/**
 * Channel chase rates, 1/s (render/channel.ts): `enter` for anything arriving or leaving (station and passenger
 * pop-in, line draw-in, train fades), `emphasis` for hover, selection and dimming, the train's headlight, and the
 * camera's auto-fit. 3/k is when a chase is 95 % done. Reduced motion snaps them all.
 */
export const CHASE_K = { enter: 14, emphasis: 18, light: 10, camera: 6 } as const;
/** One-shot effects, seconds. The gameplay ones stay inside §7's 400 ms; `grey` starts the game-over sequence. */
export const FX_S = { fly: 0.15, shake: 0.3, sparkle: 0.4, gaveUp: 0.4, grey: 0.3 } as const;
/** The crowding arc's pulse period, seconds: calm, then quicker once the timer passes 80 % (§7). */
export const CROWD_PULSE_S = { calm: 1.2, danger: 0.5 } as const;

// ── City Creator (CITY-004): what each difficulty preset fills in. Normal is Verrow's, which an empty map starts from ──
export const SCENARIO_PRESETS = {
  easy: {
    difficulty: 0.8,
    maxLines: 7,
    start: { lines: 4, locos: 4, cars: 1, crossings: 4, interchanges: 1 },
  }, // [T]
  normal: {
    difficulty: 1,
    maxLines: 6,
    start: { lines: 3, locos: 3, cars: 0, crossings: 3, interchanges: 0 },
  }, // [T]
  hard: {
    difficulty: 1.25,
    maxLines: 5,
    start: { lines: 2, locos: 2, cars: 0, crossings: 2, interchanges: 0 },
  }, // [T]
} as const;
