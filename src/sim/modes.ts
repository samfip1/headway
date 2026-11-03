// Game modes are data-only presets (MODE-001, tech spec §13). The simulation reads world.rules flags and never a mode name.
import type { CityConfig, ModeRules } from './types';

// `tides` is overridden by City Select's "Living City" switch (TIDES-002, D-128); on by default (TIDES-004, D-131).
const CLASSIC = {
  gameOver: true,
  unlimited: false,
  upgrades: 'weekly',
  overflow: 'timer',
  tides: true,
  editableMap: false,
  demandScale: 1,
} as const;

export const MODES = {
  classic: CLASSIC,
  // A map from the City Creator (MODE-004): Classic's rules. The map's own scenario (demand, line limit, stock,
  // spacing, tides) lives in its CityConfig, and its tides at 0 turn `tides` off.
  custom: CLASSIC,
  // A sandbox (MODE-002): no running out, no game over, no weekly picks, and stations to add, move and remove.
  zen: {
    gameOver: false,
    unlimited: true,
    upgrades: 'none',
    overflow: 'ignore',
    tides: true,
    editableMap: true,
    demandScale: 0.6,
    interchangeRemovable: true,
    maxSpeed: 8,
  },
  // Long play (MODE-003): nothing ends the run but the player. An overflowing station's excess give up and count as
  // lost, and upgrades come with deliveries instead of weeks.
  endless: {
    gameOver: false,
    unlimited: false,
    upgrades: 'ridership',
    overflow: 'giveUp',
    tides: true,
    editableMap: false,
    demandScale: 1,
  },
} as const satisfies Record<string, ModeRules>;

export type ModeId = keyof typeof MODES;

type Check = (v: unknown) => boolean;
const bool: Check = (v) => typeof v === 'boolean';
const whole: Check = (v) => Number.isSafeInteger(v) && (v as number) >= 1;
const optional =
  (c: Check): Check =>
  (v) =>
    v === undefined || c(v);
const objective: Check = (v) => {
  const o = v as Partial<Record<string, unknown>> | null;
  if (typeof o !== 'object' || o === null) return false;
  if (o.kind === 'deliver') return whole(o.n) && optional(whole)(o.withinWeeks);
  if (o.kind === 'survive') return whole(o.weeks);
  return o.kind === 'calmInterchanges' && typeof o.minutes === 'number' && o.minutes > 0 && o.minutes < 1e6;
};

// Every ModeRules key and the values it takes. The mapped type makes a new rule flag a compile error until it's here.
const RULE_CHECKS: { [K in keyof ModeRules]-?: Check } = {
  gameOver: bool,
  unlimited: bool,
  upgrades: (v) => v === 'weekly' || v === 'ridership' || v === 'none',
  overflow: (v) => v === 'timer' || v === 'giveUp' || v === 'ignore',
  tides: bool,
  editableMap: bool,
  demandScale: (v) => typeof v === 'number' && v > 0 && v <= 100,
  lineCap: optional(whole),
  objective: optional(objective),
  startCrossings: optional((v) => Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= 99),
  interchangeRemovable: optional(bool),
  maxSpeed: optional((v) => v === 4 || v === 8),
  lockLines: optional(bool),
};
const RULE_KEYS = Object.keys(RULE_CHECKS) as (keyof ModeRules)[];

/** What's wrong with untrusted rules (a replay, a shared challenge), one line each: none means they're good. */
export function rulesErrors(x: unknown): string[] {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return ['rules: must be an object'];
  const r = x as Record<string, unknown>;
  const errors = Object.keys(r)
    .filter((k) => !Object.hasOwn(RULE_CHECKS, k))
    .map((k) => `rules.${k}: unknown rule`);
  for (const k of RULE_KEYS) if (!RULE_CHECKS[k](r[k])) errors.push(`rules.${k}: invalid value`);
  return errors;
}

/**
 * A preset with overrides (daily challenges, custom games) laid on top. Keys that are not rules are ignored.
 * @example
 * rulesFor('classic', { lineCap: 3, demandScale: 1.2 })
 */
export function rulesFor(mode: ModeId, overrides: Partial<ModeRules> = {}): ModeRules {
  const rules: Record<string, unknown> = { ...MODES[mode] };
  for (const k of RULE_KEYS)
    if (Object.hasOwn(overrides, k) && overrides[k] !== undefined) rules[k] = overrides[k];
  return rules as unknown as ModeRules;
}

/** A City Creator map's rules (MODE-004): Custom's, with no tides on a map whose tides are at nothing, whatever City
 *  Select last said (D-146). */
export const customRules = (city: Pick<CityConfig, 'tideStrength'>): ModeRules =>
  rulesFor('custom', { tides: (city.tideStrength ?? 1) > 0 });
