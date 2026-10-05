// Stat (UI-004, design spec §6): a caps label over a tabular value, with an optional delta chip.
import type { ReactNode } from 'react';
import { Badge } from './Badge';
import { cx } from './cx';

export interface StatProps {
  label: ReactNode;
  value: ReactNode;
  /** Change since last time; positive reads as good unless `lowerIsBetter`. */
  delta?: number;
  lowerIsBetter?: boolean;
  /** How the delta's size reads, e.g. `(n) => \`${n} %\``; the sign is added for you. */
  formatDelta?: (n: number) => string;
  className?: string;
}

export function Stat({ label, value, delta, lowerIsBetter, formatDelta = String, className }: StatProps) {
  const good = delta !== undefined && (lowerIsBetter ? delta < 0 : delta > 0);
  return (
    <div className={cx('grid gap-0.5', className)}>
      <span className="text-xs text-text-3 uppercase">{label}</span>
      <span className="flex items-baseline gap-2">
        <span className="text-lg font-semibold text-text-1 tabular-nums">{value}</span>
        {delta !== undefined && delta !== 0 && (
          <Badge tone={good ? 'success' : 'danger'} className="tabular-nums">
            {delta > 0 ? '+' : '−'}
            {formatDelta(Math.abs(delta))}
          </Badge>
        )}
      </span>
    </div>
  );
}
