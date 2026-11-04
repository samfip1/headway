// Whole-world invariants (TEST-004): what must hold after every tick, whatever the player did. The fuzz test checks
// them; a debug build could too. Returns one message per violation, [] when the world is consistent.
import { trainCapacity } from './boarding';
import { inventoryInvariant } from './inventory';
import { legsFor } from './line-geometry';
import { lineInvariant } from './lines';
import { detourGeometry } from './trains';
import type { Id, World } from './types';

/** Paths of every number in `x` that is NaN or ±Infinity. */
function nonFinite(x: unknown, path: string, out: string[]): void {
  if (typeof x === 'number') {
    if (!Number.isFinite(x)) out.push(`${path} is ${x}`);
  } else if (x && typeof x === 'object')
    for (const [k, v] of Object.entries(x)) nonFinite(v, `${path}.${k}`, out);
}

export function checkInvariants(w: World): string[] {
  const out = [...lineInvariant(w), ...inventoryInvariant(w)];
  nonFinite(w, 'world', out);

  // Every passenger is waiting, riding, delivered or lost: none appear or vanish.
  const waiting = w.stations.flatMap((s) => s.waiting);
  const riding = w.trains.flatMap((t) => t.riders);
  const { spawned, delivered, lost } = w.stats;
  const present = waiting.length + riding.length;
  if (spawned !== present + delivered + lost)
    out.push(`passengers: spawned ${spawned} ≠ ${present} present + ${delivered} delivered + ${lost} lost`);

  // One id counter for everything, and ids are never reused.
  const seen = new Set<Id>();
  for (const { id } of [...w.stations, ...w.lines, ...w.trains, ...waiting, ...riding]) {
    if (seen.has(id)) out.push(`id ${id} is used twice`);
    if (!(id < w.nextId)) out.push(`id ${id} is not below nextId ${w.nextId}`);
    seen.add(id);
  }

  for (const s of w.stations)
    if (!(s.crowd >= 0 && s.crowd <= 1)) out.push(`station ${s.id}: crowd ${s.crowd} outside [0, 1]`);

  const stationIds = new Set(w.stations.map((s) => s.id));
  for (const t of w.trains) {
    const at = `train ${t.id}`;
    if (t.riders.length > trainCapacity(t))
      out.push(`${at}: ${t.riders.length} riders, capacity ${trainCapacity(t)}`);
    if (t.detour) {
      const total = detourGeometry(t.detour).cum.at(-1)!;
      if (t.detour.length < 2 || t.detour.length % 2)
        out.push(`${at}: detour has ${t.detour.length} numbers`);
      if (t.to === undefined || !stationIds.has(t.to))
        out.push(`${at}: detour ends at missing station ${t.to}`);
      if (!(t.dist >= 0 && t.dist <= total)) out.push(`${at}: dist ${t.dist} off its detour (0–${total})`);
    } else if (t.line === null) {
      if (!(t.dwell > 0)) out.push(`${at}: shunting with dwell ${t.dwell}`);
      if (t.riders.length) out.push(`${at}: shunting with ${t.riders.length} riders`);
    } else {
      const g = legsFor(w, t.line);
      const total = g?.cum.at(-1);
      if (total === undefined) out.push(`${at}: on missing line ${t.line}`);
      else if (!(t.dist >= 0 && t.dist <= total))
        out.push(`${at}: dist ${t.dist} off line ${t.line} (0–${total})`);
    }
  }
  return out;
}
