// The only module that changes world.inv (RES-001). Counts never go negative, and
// available + in use = owned for every kind. In `rules.unlimited` (Zen) nothing is ever used up.
import type { ResourceKind, Train, World } from './types';

/** Carriages a train holds from the inventory: its own, and the one a bullet takes to run (TRAIN-006). */
export const carsHeld = (t: Train): number => t.cars + (t.kind === 'bullet' ? 1 : 0);

export function canSpend(w: World, kind: ResourceKind, n = 1): boolean {
  return w.rules.unlimited || w.inv[kind] >= n;
}

/** Take n from the available pool. Returns false, changing nothing, if there aren't enough. */
export function spend(w: World, kind: ResourceKind, n = 1): boolean {
  if (!canSpend(w, kind, n)) return false;
  if (!w.rules.unlimited) w.inv[kind] -= n;
  return true;
}

/** Return n that were in use. Never exceeds what is owned. */
export function refund(w: World, kind: ResourceKind, n = 1): void {
  if (!w.rules.unlimited) w.inv[kind] = Math.min(w.inv[kind] + n, w.inv.owned[kind]);
}

/** New resources: the weekly locomotive and upgrade picks (PROG-003). Raises owned and available together. */
export function grant(w: World, kind: ResourceKind, n = 1): void {
  w.inv.owned[kind] += n;
  w.inv[kind] += n;
}

/** Violations of available + in use = owned, one message each; [] when consistent. Used by TEST-004's fuzzing. */
export function inventoryInvariant(w: World): string[] {
  if (w.rules.unlimited) return [];
  const inUse: Record<ResourceKind, number> = {
    lines: w.lines.length,
    locos: w.trains.length,
    cars: w.trains.reduce((n, t) => n + carsHeld(t), 0),
    crossings: w.lines.reduce((n, l) => n + l.crossings, 0),
    interchanges: w.stations.filter((s) => s.interchange).length,
  };
  const out: string[] = [];
  for (const k of Object.keys(inUse) as ResourceKind[]) {
    const avail = w.inv[k],
      owned = w.inv.owned[k];
    if (avail < 0 || avail + inUse[k] !== owned)
      out.push(`${k}: available ${avail} + in use ${inUse[k]} ≠ owned ${owned}`);
  }
  return out;
}
