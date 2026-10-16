// The HUD's building blocks (UI-007): an island is a panel floating over the map, a chip is an item inside one.
import type { ComponentProps } from 'react';
import { cx } from '@/ui/cx';

/** A pill-shaped item inside an island: the line strip's chips and the dock's items. 44 px square or more on touch. */
export const CHIP =
  'inline-flex h-8 items-center justify-center gap-1.5 rounded-pill px-2 text-sm font-medium whitespace-nowrap ' +
  'tabular-nums outline-offset-1 focus-visible:outline-2 focus-visible:outline-accent-strong lg:px-2.5 ' +
  'pointer-coarse:h-11 pointer-coarse:min-w-11 lg:pointer-coarse:px-3.5';

/** A chip that is a live button: hover and press as Button's ghost (design spec §6); the timing is global.css's. */
export const PRESS = 'cursor-pointer hover:bg-surface-3 active:scale-97 active:duration-(--dur-instant)';

/** `dense` is for islands of chips, which bring their own padding. */
export function Island({ dense, className, ...rest }: ComponentProps<'div'> & { dense?: boolean }) {
  return (
    <div
      data-island
      className={cx(
        'pointer-events-auto rounded-lg bg-surface-1 shadow-e1',
        dense ? 'p-1.5' : 'px-3 py-2',
        className,
      )}
      {...rest}
    />
  );
}
