// Select (UI-003, design spec §6): a styled native <select>, so the platform picker, typeahead and keyboard all
// work as usual. Pass <option> elements as children.
import type { ComponentProps } from 'react';
import { cx } from './cx';
import { FieldNotes, useField, type FieldProps } from './Field';

export type SelectProps = FieldProps & Omit<ComponentProps<'select'>, 'multiple' | 'size'>;

export function Select({ label, hint, error, disabled, className, children, ...rest }: SelectProps) {
  const f = useField({ hint, error });
  return (
    <div className={cx('grid gap-1.5', disabled && 'opacity-40', className)}>
      <label htmlFor={f.id} className="text-sm text-text-1">
        {label}
      </label>
      <div className="relative">
        <select
          {...rest}
          id={f.id}
          disabled={disabled}
          aria-invalid={f.invalid}
          aria-describedby={f.describedBy}
          className={cx(
            'h-10 w-full cursor-pointer appearance-none rounded-md border border-hairline bg-surface-2 pr-9 pl-3',
            'text-sm text-text-1 outline-offset-2 hover:bg-surface-3 pointer-coarse:min-h-11',
            'transition-[background-color] duration-(--dur-fast) ease-standard',
            'focus-visible:outline-2 focus-visible:outline-accent-strong',
            'aria-invalid:border-danger aria-invalid:outline-2 aria-invalid:outline-danger',
            disabled && 'pointer-events-none',
          )}
        >
          {children}
        </select>
        {/* Chevron in the 24-unit glyph box (D-53: our own glyphs, no icon set). */}
        <svg
          aria-hidden
          viewBox="0 0 24 24"
          className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-text-2"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </div>
      <FieldNotes hint={hint} error={error} hintId={f.hintId} errorId={f.errorId} />
    </div>
  );
}
