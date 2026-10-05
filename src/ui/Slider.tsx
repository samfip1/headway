// Slider (UI-003, design spec §6): a native range input. The track fill reads --val, set from the value; a
// bubble over the thumb shows the value while dragging. Arrows step by `step`, PageUp/PageDown by 10 steps.
import { useState, type ComponentProps, type CSSProperties, type KeyboardEvent } from 'react';
import { cx } from './cx';
import { FieldNotes, useField, type FieldProps } from './Field';

export type SliderProps = FieldProps &
  Omit<ComponentProps<'input'>, 'type' | 'value' | 'onChange' | 'min' | 'max' | 'step'> & {
    value: number;
    onChange: (value: number) => void;
    min?: number;
    max?: number;
    step?: number;
    /** How the value reads in the label row and the bubble. */
    format?: (value: number) => string;
  };

export function Slider({
  label,
  hint,
  error,
  value,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  format = String,
  disabled,
  className,
  onKeyDown,
  ...rest
}: SliderProps) {
  const f = useField({ hint, error });
  const [dragging, setDragging] = useState(false);
  const frac = max > min ? (Math.min(max, Math.max(min, value)) - min) / (max - min) : 0;

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(e);
    const dir = e.key === 'PageUp' ? 1 : e.key === 'PageDown' ? -1 : 0;
    if (!dir || e.defaultPrevented) return;
    e.preventDefault(); // browsers step by 10 % of the range; the spec says 10 steps
    onChange(Math.min(max, Math.max(min, value + dir * step * 10)));
  };

  return (
    <div className={cx('grid gap-1.5', disabled && 'opacity-40', className)}>
      <div className="flex items-baseline justify-between gap-4 text-sm">
        <label htmlFor={f.id} className="text-text-1">
          {label}
        </label>
        <output htmlFor={f.id} className="text-text-2 tabular-nums">
          {format(value)}
        </output>
      </div>
      <div className="relative">
        <input
          {...rest}
          id={f.id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          aria-invalid={f.invalid}
          aria-describedby={f.describedBy}
          className={cx('slider', disabled && 'pointer-events-none')}
          style={{ '--val': `${frac * 100}%` } as CSSProperties}
          onChange={(e) => onChange(e.currentTarget.valueAsNumber)}
          onKeyDown={onKey}
          onPointerDown={() => {
            setDragging(true);
            addEventListener('pointerup', () => setDragging(false), { once: true });
            addEventListener('pointercancel', () => setDragging(false), { once: true });
          }}
        />
        {dragging && (
          <span
            aria-hidden
            className="pointer-events-none absolute bottom-full mb-1 -translate-x-1/2 rounded-sm bg-text-1 px-1.5 text-xs text-land tabular-nums shadow-e2"
            style={{ left: `calc(${frac} * (100% - var(--thumb)) + var(--thumb) / 2)` }}
          >
            {format(value)}
          </span>
        )}
      </div>
      <FieldNotes hint={hint} error={error} hintId={f.hintId} errorId={f.errorId} />
    </div>
  );
}
