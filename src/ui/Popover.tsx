// Popover (UI-004, design spec §6): an `auto` popover opened by its trigger through `popovertarget`, so the
// browser gives click-toggle, light dismiss and Esc. This adds placement, aria-expanded/aria-controls, and moves
// focus inside when it opens.
import {
  cloneElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type ToggleEvent,
} from 'react';
import { cx } from './cx';
import { positionNear, type Side } from './place';

export interface PopoverProps {
  /** One button; it gets popovertarget, aria-expanded and aria-controls. */
  trigger: ReactElement<{
    popoverTarget?: string;
    'aria-expanded'?: boolean;
    'aria-controls'?: string;
    'aria-describedby'?: string;
  }>;
  /** Accessible name of the panel. */
  label: string;
  side?: Side;
  className?: string;
  children: ReactNode;
  /** Passed on to the trigger, so a Tooltip wrapped round the popover still describes the button. */
  'aria-describedby'?: string;
}

export const FOCUSABLE =
  'button:not(:disabled), [href], input:not(:disabled), select, textarea, [tabindex]:not([tabindex="-1"])';

export function Popover({
  trigger,
  label,
  side = 'bottom',
  className,
  children,
  'aria-describedby': describedBy,
}: PopoverProps) {
  const id = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  const place = () => {
    const at = anchor.current?.firstElementChild;
    if (at && panel.current) positionNear(at, panel.current, side);
  };

  const onToggle = (e: ToggleEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const isOpen = e.newState === 'open';
    setOpen(isOpen);
    if (!isOpen) return;
    place();
    el.dataset.placed = '';
    (el.querySelector<HTMLElement>(FOCUSABLE) ?? el).focus();
  };

  useEffect(() => {
    if (!open) return;
    addEventListener('scroll', place, true);
    addEventListener('resize', place);
    return () => {
      removeEventListener('scroll', place, true);
      removeEventListener('resize', place);
    };
  });

  return (
    <span ref={anchor} className="inline-flex">
      {cloneElement(trigger, {
        popoverTarget: id,
        'aria-expanded': open,
        'aria-controls': id,
        ...(describedBy ? { 'aria-describedby': describedBy } : {}),
      })}
      <div
        ref={panel}
        id={id}
        popover="auto"
        role="dialog"
        aria-label={label}
        tabIndex={-1}
        // Hidden until placed, so it never flashes at the default centre.
        onBeforeToggle={(e) => void (e.newState === 'open' && delete e.currentTarget.dataset.placed)}
        onToggle={onToggle}
        className={cx(
          'fixed inset-auto m-0 max-w-[calc(100vw-1rem)] rounded-lg border border-hairline bg-surface-2 p-3',
          'text-sm text-text-1 shadow-e2 outline-none not-data-placed:invisible',
          className,
        )}
      >
        {children}
      </div>
    </span>
  );
}
