// Accessible line patterns (design spec §4.2, DESIGN-005): each line has its own pattern as well as its colour,
// so colour is never needed to tell lines apart. Used when the accessibility setting is on, and always in High
// Contrast (CANVAS-006).

export type LinePattern = {
  /** `setLineDash` lengths in CSS px on screen, for the 7 px line at zoom 1 (divide by zoom in world space).
   * Lines keep their round caps, so each dash shows `dash + lineWidth` long and each gap `lineWidth` shorter:
   * a 0-length dash is a dot. Empty means solid. */
  dash: number[];
  /** Two thin parallel rails instead of one stroke. */
  double?: boolean;
  /** Short cross-ticks (sleepers) along the line. */
  ticks?: boolean;
};

/** Index 0 is line 1. */
export const LINE_PATTERNS: readonly LinePattern[] = [
  { dash: [] }, // 1 Ember: solid
  { dash: [20, 16] }, // 2 Tide: long dash
  { dash: [0, 14] }, // 3 Citron: dots
  { dash: [], double: true }, // 4 Fern: double rail
  { dash: [16, 14, 0, 14] }, // 5 Orchid: dash-dot
  { dash: [], ticks: true }, // 6 Saffron: sleepers
  { dash: [6, 14] }, // 7 Frost: short dash
];

/** The lines' names (design spec §4.2), index 0 is line 1. */
export const LINE_NAMES: readonly string[] = [
  'Ember',
  'Tide',
  'Citron',
  'Fern',
  'Orchid',
  'Saffron',
  'Frost',
];
