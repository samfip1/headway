// Leaderboard handles (DAILY-004): made up on the device from fixed words and a number, "Amber Ferry 27". No one
// types a name, so a handle holds no personal data and there is nothing in one to moderate.
const COLOURS = [
  'Amber',
  'Cobalt',
  'Slate',
  'Rust',
  'Teal',
  'Ochre',
  'Copper',
  'Ivory',
  'Olive',
  'Jade',
  'Coral',
  'Indigo',
];
const THINGS = [
  'Ferry',
  'Tram',
  'Signal',
  'Platform',
  'Junction',
  'Viaduct',
  'Depot',
  'Shuttle',
  'Ticket',
  'Switch',
  'Gauge',
  'Tunnel',
];

/** A new handle. `rand` gives 0–1, as Math.random does. */
export const newHandle = (rand: () => number): string =>
  `${COLOURS[Math.floor(rand() * COLOURS.length)]} ${THINGS[Math.floor(rand() * THINGS.length)]} ${10 + Math.floor(rand() * 90)}`;

const HANDLE = new RegExp(`^(${COLOURS.join('|')}) (${THINGS.join('|')}) [1-9][0-9]$`);
/** Whether `x` is a handle `newHandle` could have made: a server takes no other. */
export const isHandle = (x: unknown): x is string => typeof x === 'string' && HANDLE.test(x);
