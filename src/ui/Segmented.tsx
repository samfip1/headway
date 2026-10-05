// SegmentedControl (UI-003, design spec §6): a native radio group, so arrow keys move the choice. An indicator
// slides to the selected option with `transform`, measured from its offsetLeft/offsetWidth (ResizeObserver
// re-measures when fonts or the layout change).
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cx } from './cx';
import { FieldNotes, useField, type FieldProps } from './Field';

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
}

export type SegmentedProps<T extends string> = FieldProps & {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  /** Keeps the label for assistive tech only, where the options speak for themselves. */
  hideLabel?: boolean;
  className?: string;
};

export function Segmented<T extends string>({
  label,
  hint,
  error,
  options,
  value,
  onChange,
  disabled,
  hideLabel,
  className,
}: SegmentedProps<T>) {
  const f = useField({ hint, error });
  const track = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ x: number; w: number } | null>(null);

  useLayoutEffect(() => {
    const el = track.current;
    if (!el) return;
    const measure = () => {
      const sel = el.querySelector<HTMLElement>('[data-selected]');
      setBox(sel ? { x: sel.offsetLeft, w: sel.offsetWidth } : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [value, options]);

  return (
    <fieldset
      disabled={disabled}
      aria-describedby={f.describedBy}
      className={cx('grid min-w-0 gap-1.5', disabled && 'opacity-40', className)}
    >
      <legend className={cx('mb-1.5 text-sm text-text-1', hideLabel && 'sr-only')}>{label}</legend>
      <div
        ref={track}
        className={cx(
          'relative grid w-fit max-w-full auto-cols-fr grid-flow-col rounded-md border border-hairline bg-surface-3 p-0.5',
          f.invalid && 'outline-2 outline-offset-2 outline-danger',
        )}
      >
        {box && (
          <span
            aria-hidden
            className="absolute inset-y-0.5 left-0 rounded-sm border border-hairline bg-surface-2 shadow-e1 transition-[translate,width] duration-(--dur-fast) ease-standard"
            style={{ width: box.w, translate: `${box.x}px 0` }}
          />
        )}
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <label
              key={o.value}
              data-selected={selected || undefined}
              className={cx(
                'relative flex h-8 cursor-pointer items-center justify-center rounded-sm px-3 text-sm whitespace-nowrap',
                'outline-offset-1 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent-strong',
                'pointer-coarse:min-h-11 pointer-coarse:min-w-11',
                selected ? 'font-semibold text-text-1' : 'text-text-2 hover:text-text-1',
                o.disabled && 'pointer-events-none opacity-40',
              )}
            >
              <input
                type="radio"
                name={f.id}
                value={o.value}
                checked={selected}
                disabled={o.disabled}
                aria-invalid={f.invalid}
                onChange={() => onChange(o.value)}
                className="sr-only"
              />
              {o.label}
            </label>
          );
        })}
      </div>
      <FieldNotes hint={hint} error={error} hintId={f.hintId} errorId={f.errorId} />
    </fieldset>
  );
}
