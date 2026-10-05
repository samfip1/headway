// A key hint (UI-004): micro caps in a hairline box drawn in the current colour, so it sits on any surface.
import type { ComponentProps } from 'react';
import { cx } from './cx';

export function Kbd({ className, ...rest }: ComponentProps<'kbd'>) {
  return (
    <kbd
      className={cx(
        'rounded-xs border border-current/25 px-1 font-sans text-micro uppercase opacity-70',
        className,
      )}
      {...rest}
    />
  );
}
