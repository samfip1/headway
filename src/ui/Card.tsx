// Card (UI-004, design spec §6): surface-2, hairline, radius lg, e1, padding 20. A card with `selected` set is a
// toggle button (aria-pressed): hover lifts it to e2, selected draws a 2px accent edge inside the card, so it never
// looks like the focus ring outside it (A11Y-005: focus selects a city, then moves on). Disabled or locked
// cards are at 60 % opacity; locked shows a lock badge and the reason, and stays focusable so it can be read. A card
// that isn't a control (Stats) keeps full contrast: only an inactive control may fall below it, so its badge says it.
import type { ComponentProps, ReactNode } from 'react';
import { Badge } from './Badge';
import { cx } from './cx';

type CardOwn = {
  /** Makes the card selectable; true draws the selected outline. */
  selected?: boolean;
  disabled?: boolean;
  /** Why it is locked; shown on a lock badge. */
  locked?: ReactNode;
  className?: string;
  children?: ReactNode;
};
export type CardProps = CardOwn & Omit<ComponentProps<'button'>, keyof CardOwn | 'type'>;

/** The card's surface, for a card that is a plain action button. */
export const CARD =
  'grid gap-3 rounded-lg border border-hairline bg-surface-2 p-5 text-left text-text-1 shadow-e1';

export function Card({ selected, disabled, locked, className, children, onClick, ...rest }: CardProps) {
  const inert = disabled || !!locked;
  const body = (
    <>
      {locked && (
        <Badge className="justify-self-start">
          <LockGlyph />
          {locked}
        </Badge>
      )}
      {children}
    </>
  );
  if (selected === undefined) return <div className={cx(CARD, className)}>{body}</div>;
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      aria-disabled={locked ? true : undefined}
      className={cx(
        CARD,
        'outline-offset-2 transition-[box-shadow] duration-(--dur-fast) ease-standard',
        'focus-visible:outline-2 focus-visible:outline-accent-strong',
        selected && 'border-accent inset-ring-1 inset-ring-accent',
        inert ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:shadow-e2',
        className,
      )}
      onClick={(e) => (inert ? e.preventDefault() : onClick?.(e))}
      {...rest}
    >
      {body}
    </button>
  );
}

/** Padlock in the 24-unit glyph box (D-53). */
export function LockGlyph({ className = 'size-3' }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={className} fill="currentColor">
      <path
        fillRule="evenodd"
        d="M7 10V8a5 5 0 0 1 10 0v2h1a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V11a1 1 0 0 1 1-1zm3 0h4V8a2 2 0 0 0-4 0z"
      />
    </svg>
  );
}
