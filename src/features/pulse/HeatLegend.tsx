// The Pulse heat legend (PULSE-002): the map's heat ramp from low to high, over the land colour, as the heat layer
// draws it (pulse-heat.ts). For the Pulse sheet (PULSE-005).
import { cx } from '@/ui/cx';

const at = (token: string, alpha: string) =>
  `color-mix(in srgb, var(--${token}) calc(${alpha} * 100%), transparent)`;
const RAMP = [
  'linear-gradient(to right, transparent',
  at('info', 'var(--heat-low)'),
  at('warning', '(var(--heat-low) + var(--heat-high)) / 2'),
  `${at('danger', 'var(--heat-high)')}), var(--land)`,
].join(', ');

export function HeatLegend({ className }: { className?: string }) {
  return (
    <div className={cx('grid gap-1 text-xs text-text-2', className)}>
      <div
        role="img"
        aria-label="Heat: where new passengers appear, from few to many"
        className="h-2.5 rounded-pill border border-hairline"
        style={{ background: RAMP }}
      />
      <div className="flex justify-between" aria-hidden>
        <span>Low</span>
        <span>High</span>
      </div>
    </div>
  );
}
