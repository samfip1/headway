// Stepper: a whole number with − and + either side (CITY-002). Easier to hit on a phone than a number field, and a
// value out of range can't be typed.
import { IconButton } from './Button';

/** A whole number with a button either side. */
export function Stepper(p: {
  label: string;
  value: number;
  show: string;
  less: string;
  more: string;
  min: number;
  max: number;
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label={p.label} className="flex items-center justify-between gap-2 text-sm">
      <span className="text-text-2">{p.label}</span>
      <span className="flex items-center gap-1">
        <IconButton
          size="sm"
          label={p.less}
          disabled={p.disabled || p.value <= p.min}
          onClick={() => p.onChange(p.value - 1)}
        >
          −
        </IconButton>
        <output className="min-w-16 text-center tabular-nums">{p.show}</output>
        <IconButton
          size="sm"
          label={p.more}
          disabled={p.disabled || p.value >= p.max}
          onClick={() => p.onChange(p.value + 1)}
        >
          +
        </IconButton>
      </span>
    </div>
  );
}
