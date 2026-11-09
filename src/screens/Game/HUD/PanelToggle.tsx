// The buttons that open the HUD's panels on phones (UI-019, design spec §10): the tabs of the bottom bar in portrait,
// the two corner pills in landscape. Each shows the number worth seeing while its panel is closed.
import { useHud } from '@/app/GameContext';
import type { HudSnapshot } from '@/engine/hud-store';
import { cx } from '@/ui/cx';
import { CHIP, PRESS } from './Islands';

export type Panel = 'lines' | 'stock' | 'speed';
export const panelId = (p: Panel) => `hud-${p}`;

const LABEL: Record<Panel, string> = { lines: 'Lines', stock: 'Stock', speed: 'Speed' };
const VALUE: Record<Panel, (s: HudSnapshot) => string> = {
  lines: (s) => `${s.lines.length}/${s.owned.lines}`,
  stock: ({ inv, unlimited }) =>
    unlimited ? '∞' : String(inv.locos + inv.cars + inv.crossings + inv.interchanges),
  speed: (s) => (s.paused ? 'Paused' : `${s.speed}×`),
};
/** The upgrades that land in a closed panel fly to its button instead (UI-011). */
const HOLDS: Record<Panel, string | undefined> = {
  lines: 'lines',
  stock: 'locos cars crossings interchanges',
  speed: undefined,
};

/** A HUD button that opens something: underlined in the accent while it's open. The Pulse button uses it too. */
export const toggleLook = (open: boolean) =>
  cx(
    CHIP,
    PRESS,
    open
      ? 'bg-surface-3 text-text-1 underline decoration-accent decoration-2 underline-offset-4'
      : 'text-text-2',
  );

export function PanelToggle({
  panel,
  open,
  onToggle,
  className,
  label = LABEL[panel],
}: {
  panel: Panel;
  open: boolean;
  onToggle: (p: Panel) => void;
  className?: string;
  label?: string;
}) {
  const value = useHud(VALUE[panel]);
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={panelId(panel)}
      data-stock-tab={HOLDS[panel]}
      onClick={() => onToggle(panel)}
      className={cx(toggleLook(open), className)}
    >
      {/* One box, so the underline runs under both */}
      <span>
        {label} <span className="text-text-1">{value}</span>
      </span>
    </button>
  );
}
