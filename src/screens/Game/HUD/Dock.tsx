// The resource dock (UI-009, design spec §9 B, FR-RES-02): what the player has left to place, bottom right.
// Locomotives, carriages, crossings (a bridge or a tunnel, by city) and interchanges, each with its count. A count
// that changes bumps; a count of zero is dimmed. Hovering or focusing an item says what it does. Each item is a
// button that opens a popover, which also gives the key that places one from the map (A11Y-003). Locomotives, carriages and interchanges
// are also drag sources (INPUT-005): `onPick` gets the press, and the drop tool decides whether it becomes a drag.
// The dock is a drop target too: a train dragged onto it goes back to the depot, and the drop tool marks it
// `data-over` while one is over it (INPUT-007).
import { useState } from 'react';
import { useHud } from '@/app/GameContext';
import { CAR_CAPACITY, INTERCHANGE_CAPACITY } from '@/content/balance';
import type { Resource } from '@/render/symbols';
import type { CityConfig, Inventory } from '@/sim/types';
import { cx } from '@/ui/cx';
import { Popover } from '@/ui/Popover';
import { Symbol } from '@/ui/Symbol';
import { Tooltip } from '@/ui/Tooltip';
import { CHIP, Island, PRESS } from './Islands';
import { panelId } from './PanelToggle';

type Item = {
  kind: Exclude<keyof Inventory, 'lines'>;
  glyph: Resource;
  name: string;
  one: string;
  does: string;
};

export const itemsFor = (skin: CityConfig['crossingSkin']): Item[] => [
  {
    kind: 'locos',
    glyph: 'loco',
    name: 'Locomotives',
    one: 'Locomotive',
    does: 'Runs one more train on a line',
  },
  {
    kind: 'cars',
    glyph: 'car',
    name: 'Carriages',
    one: 'Carriage',
    does: `Adds ${CAR_CAPACITY} seats to a train, or makes one a bullet train`,
  },
  {
    kind: 'crossings',
    glyph: skin,
    name: skin === 'bridge' ? 'Bridges' : 'Tunnels',
    one: skin === 'bridge' ? 'Bridge' : 'Tunnel',
    does: 'Each one takes a line across the water once',
  },
  {
    kind: 'interchanges',
    glyph: 'interchange',
    name: 'Interchanges',
    one: 'Interchange',
    does: `Lets a station hold ${INTERCHANGE_CAPACITY} passengers and load trains faster`,
  },
];

/** The key that places one while building on the map with the keyboard (A11Y-003). */
const KEYS: Partial<Record<Item['kind'], string>> = {
  locos: 'On the map, T adds a train to the picked line.',
  cars: "On the map, C adds one to the picked line's train with the fewest.",
  interchanges: 'On the map, I makes the focused station one.',
};

/** A number that scales 1.15 → 1 each time it changes, but not when it first shows. */
function Count({ n }: { n: number }) {
  const [shown, setShown] = useState(n);
  const [changes, setChanges] = useState(0);
  if (n !== shown) {
    setShown(n);
    setChanges(changes + 1);
  }
  return (
    <span
      key={changes} // a new element restarts the animation
      className={cx('inline-block', changes > 0 && 'animate-[bump_var(--dur-base)_var(--ease-enter)]')}
    >
      {n}
    </span>
  );
}

export function Dock({
  crossingSkin,
  hidden,
  onPick,
}: {
  crossingSkin: CityConfig['crossingSkin'];
  hidden: boolean;
  /** A press on an item that can be dragged onto the map. */
  onPick?: (kind: 'locos' | 'cars' | 'interchanges', e: PointerEvent) => void;
}) {
  const inv = useHud((s) => s.inv);
  const owned = useHud((s) => s.owned);
  const unlimited = useHud((s) => s.unlimited);
  return (
    <Island
      id={panelId('stock')}
      hidden={hidden}
      dense
      data-dock
      className="data-over:outline-2 data-over:-outline-offset-2 data-over:outline-accent" // inset: the portrait sheet clips anything outside
    >
      <div
        role="group"
        aria-label="Stock"
        className="flex flex-wrap items-center justify-end gap-1 group-data-[layout=portrait]/hud:justify-around"
      >
        {itemsFor(crossingSkin).map(({ kind, glyph, name, does }) => {
          const n = inv[kind];
          return (
            <Tooltip key={kind} content={does}>
              <Popover
                label={name}
                side="top"
                trigger={
                  <button
                    type="button"
                    aria-label={`${name}, ${unlimited ? 'no limit' : n}`}
                    data-stock={kind} // where an upgrade of this kind lands (UI-011)
                    className={cx(
                      CHIP,
                      PRESS,
                      // a finger held still picks it up: no scroll, selection or callout meanwhile
                      kind !== 'crossings' && 'touch-none select-none [-webkit-touch-callout:none]',
                      n === 0 && !unlimited && 'text-text-3',
                    )}
                    {...(kind !== 'crossings' && {
                      onPointerDown: (e) => onPick?.(kind, e.nativeEvent),
                      onContextMenu: (e) => e.preventDefault(), // a long press is a pick-up, not a menu
                    })}
                  >
                    <Symbol
                      kind={glyph}
                      size={20}
                      className={n === 0 && !unlimited ? undefined : 'text-text-2'}
                    />
                    {unlimited ? <span aria-hidden>∞</span> : <Count n={n} />}
                  </button>
                }
              >
                <div className="grid max-w-60 gap-1">
                  <p className="font-medium">{name}</p>
                  <p className="text-text-2 tabular-nums">
                    {unlimited ? 'No limit in Zen' : `${n} free, ${owned[kind]} in all`}
                  </p>
                  <p className="text-text-2">{does}.</p>
                  {KEYS[kind] && <p className="text-text-2">{KEYS[kind]}</p>}
                </div>
              </Popover>
            </Tooltip>
          );
        })}
      </div>
    </Island>
  );
}
