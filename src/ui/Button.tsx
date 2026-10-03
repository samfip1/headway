// Buttons (UI-001, design spec §6): every variant, size and state, styled only from tokens.
import type { ComponentProps, ReactNode } from 'react';
import { play } from '@/audio/engine';
import { cx } from './cx';
import { Kbd } from './Kbd';
import { Spinner } from './Spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'icon';
export type ButtonSize = 'sm' | 'md' | 'lg';

const BASE =
  'inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-md font-semibold ' +
  'transition-[scale,background-color,filter] duration-(--dur-fast) ease-standard ' +
  'active:duration-(--dur-instant) outline-offset-2 focus-visible:outline-2 ' +
  'pointer-coarse:min-h-11 pointer-coarse:min-w-11 [&_svg]:size-5 [&_svg]:shrink-0';

/** `look` always applies; `live` (hover and press) only while the button can be used. */
const VARIANTS: Record<ButtonVariant, { look: string; live: string }> = {
  primary: {
    // A faded key hint is under 4.5:1 on the amber (A11Y-001)
    look: 'bg-accent text-accent-ink focus-visible:outline-accent-strong [&_kbd]:opacity-100',
    live: 'hover:brightness-106 active:scale-97',
  },
  secondary: {
    look: 'border border-hairline bg-surface-2 text-text-1 focus-visible:outline-accent-strong',
    live: 'hover:bg-surface-3 active:scale-97',
  },
  ghost: {
    look: 'text-text-1 focus-visible:outline-accent-strong',
    live: 'hover:bg-surface-3/60 active:scale-97',
  },
  danger: {
    // …and on a dark surface in the danger red (High Contrast, CITY-003)
    look: 'border border-danger text-danger focus-visible:outline-danger [&_kbd]:opacity-100',
    live: 'hover:bg-danger/12 active:scale-97',
  },
  icon: {
    look: 'text-text-1 focus-visible:outline-accent-strong',
    live: 'hover:bg-surface-3 active:scale-94',
  },
};
const SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 gap-1.5 px-3 text-sm',
  md: 'h-10 gap-2 px-4 text-sm',
  lg: 'h-13 gap-2 px-5 text-base',
};
const SQUARE: Record<ButtonSize, string> = { sm: 'size-8', md: 'size-10', lg: 'size-13' };

export type ButtonProps = ComponentProps<'button'> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Leading icon; the loading spinner takes its place. */
  icon?: ReactNode;
  iconEnd?: ReactNode;
  /** Keyboard hint shown at the end, e.g. "Space". */
  kbd?: string;
  /** Shows a spinner, sets aria-busy and ignores clicks; the width never changes. */
  loading?: boolean;
};

/**
 * A native button, `type="button"` unless told otherwise. `disabled` takes it out of the tab order;
 * `aria-disabled` keeps it focusable (for a tooltip that explains why) but still ignores clicks.
 */
export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  iconEnd,
  kbd,
  loading = false,
  type = 'button',
  className,
  children,
  onClick,
  ...rest
}: ButtonProps) {
  const ariaDisabled = rest['aria-disabled'] === true || rest['aria-disabled'] === 'true';
  const inert = rest.disabled || ariaDisabled || loading;
  const overlay = loading && !icon; // no icon slot to swap, so the spinner covers the (hidden) content
  const { look, live } = VARIANTS[variant];
  return (
    <button
      type={type}
      aria-busy={loading || undefined}
      className={cx(
        BASE,
        look,
        !inert && live,
        variant === 'icon' ? SQUARE[size] : SIZES[size],
        (rest.disabled || ariaDisabled) && 'opacity-40',
        rest.disabled && 'pointer-events-none',
        ariaDisabled && 'cursor-not-allowed',
        className,
      )}
      onClick={(e) => {
        if (inert) return e.preventDefault();
        play('press');
        onClick?.(e);
      }}
      {...rest}
    >
      {/* One grid cell holds the content and, when loading without an icon, the spinner on top of it. Stacking
          this way, not with position:absolute, leaves the button's own position free for callers. */}
      <span className="inline-grid place-items-center gap-[inherit] *:[grid-area:1/1]">
        <span className={cx('inline-flex items-center gap-[inherit]', overlay && 'invisible')}>
          {loading && icon ? <Spinner /> : icon}
          {children}
          {iconEnd}
          {kbd && <Kbd>{kbd}</Kbd>}
        </span>
        {overlay && <Spinner />}
      </span>
    </button>
  );
}

/** A square, icon-only button. `label` is required: it is the accessible name and the hover title. */
export function IconButton({
  label,
  ...rest
}: Omit<ButtonProps, 'variant' | 'icon' | 'iconEnd' | 'kbd'> & { label: string }) {
  return <Button variant="icon" aria-label={label} title={label} {...rest} />;
}
