// Switch (UI-003, design spec §6): a native checkbox with role="switch", 36 × 20, the thumb travelling in 140 ms.
// The input itself is the track; the thumb is a sibling that follows `peer-checked`. The label is the larger
// touch target.
import type { ComponentProps } from 'react';
import { cx } from './cx';
import { FieldNotes, useField, type FieldProps } from './Field';

export type SwitchProps = FieldProps &
  Omit<ComponentProps<'input'>, 'type' | 'checked' | 'onChange' | 'role'> & {
    checked: boolean;
    onChange: (checked: boolean) => void;
  };

export function Switch({ label, hint, error, checked, onChange, disabled, className, ...rest }: SwitchProps) {
  const f = useField({ hint, error });
  return (
    <div className={cx('grid gap-1.5', className)}>
      {/* Only the control dims: a disabled switch's hint says why, so it stays readable (D-119) */}
      <div
        className={cx(
          'flex items-center justify-between gap-4 text-sm pointer-coarse:min-h-11',
          disabled && 'opacity-40',
        )}
      >
        <label htmlFor={f.id} className="flex-1 cursor-pointer text-text-1">
          {label}
        </label>
        <span className="relative inline-flex shrink-0">
          <input
            {...rest}
            id={f.id}
            type="checkbox"
            role="switch"
            checked={checked}
            disabled={disabled}
            aria-invalid={f.invalid}
            aria-describedby={f.describedBy}
            onChange={(e) => onChange(e.currentTarget.checked)}
            className={cx(
              'peer h-5 w-9 cursor-pointer appearance-none rounded-pill bg-text-3/45 outline-offset-2',
              'transition-[background-color] duration-(--dur-fast) ease-standard checked:bg-accent',
              'focus-visible:outline-2 focus-visible:outline-accent-strong',
              'aria-invalid:outline-2 aria-invalid:outline-danger',
              disabled && 'pointer-events-none',
            )}
          />
          <span
            aria-hidden
            className={cx(
              'pointer-events-none absolute top-0.5 left-0.5 size-4 rounded-pill bg-text-1 shadow-e1',
              'transition-[translate,background-color] duration-(--dur-fast) ease-standard',
              'peer-checked:translate-x-4 peer-checked:bg-accent-ink',
            )}
          />
        </span>
      </div>
      <FieldNotes hint={hint} error={error} hintId={f.hintId} errorId={f.errorId} />
    </div>
  );
}
