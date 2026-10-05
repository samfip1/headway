// Modal dialog on native <dialog> (UI-002, design spec §6). showModal() gives the top layer, an inert
// background, the focus trap, Esc and focus return for free; this adds the props, the look and the motion.
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { cx } from './cx';
import { FOCUSABLE } from './Popover';

export type DialogSize = 'sm' | 'md' | 'lg';

export interface DialogProps {
  open: boolean;
  /** Asked to close (Esc, backdrop, or the browser closing it); the parent sets `open` to false. */
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  /** Actions, right-aligned; put the primary one last. */
  footer?: ReactNode;
  /** Esc and backdrop clicks close it. Default true. */
  dismissible?: boolean;
  size?: DialogSize;
  /** 'sheet' anchors it right on desktop and bottom on phones (Sheet). */
  placement?: 'center' | 'sheet';
  className?: string;
  children?: ReactNode;
}

// pointer-events-auto: the top layer doesn't reset inherited styles, and a dialog may live inside a pass-through
// layer such as the HUD.
const BOX =
  'pointer-events-auto border border-hairline bg-surface-2 p-0 text-base text-text-1 shadow-e3 ' +
  'backdrop:bg-(--backdrop) ' +
  'open:backdrop:animate-[fade-in_var(--dur-base)_var(--ease-enter)] ' +
  'data-closing:backdrop:animate-[fade-out_var(--dur-fast)_var(--ease-exit)_forwards]';
const CENTER =
  'm-auto w-[calc(100%-2rem)] rounded-xl ' +
  'open:animate-[dialog-in_var(--dur-base)_var(--ease-enter)] ' +
  'data-closing:animate-[dialog-out_var(--dur-fast)_var(--ease-exit)_forwards]';
const SHEET =
  'mx-0 mt-auto mb-0 max-h-[85dvh] w-full max-w-none rounded-t-xl ' +
  'open:animate-[sheet-in-bottom_var(--dur-base)_var(--ease-enter)] ' +
  'data-closing:animate-[sheet-out-bottom_var(--dur-fast)_var(--ease-exit)_forwards] ' +
  'md:my-0 md:mr-0 md:ml-auto md:h-full md:max-h-none md:rounded-none md:rounded-l-xl ' +
  'md:open:animate-[sheet-in-right_var(--dur-base)_var(--ease-enter)] ' +
  'md:data-closing:animate-[sheet-out-right_var(--dur-fast)_var(--ease-exit)_forwards]';
const WIDTH: Record<'center' | 'sheet', Record<DialogSize, string>> = {
  center: { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl' },
  sheet: { sm: 'md:w-80', md: 'md:w-md', lg: 'md:w-xl' },
};

export function Dialog({
  open,
  onClose,
  title,
  description,
  footer,
  dismissible = true,
  size = 'md',
  placement = 'center',
  className,
  children,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const downOnBackdrop = useRef(false);
  const id = useId();

  useEffect(() => {
    const d = ref.current!;
    if (open) {
      delete d.dataset.closing; // reopened mid-exit: the exit animation is cancelled
      if (!d.open) d.showModal();
      // A body that scrolls with nothing to focus in it is a tab stop, so the keyboard can scroll it (Chromium and
      // Firefox do this themselves; Safari doesn't).
      // ponytail: checked as it opens; watch the size if a dialog's content ever grows while it's open
      const b = body.current;
      if (b && b.scrollHeight > b.clientHeight && !b.querySelector(FOCUSABLE)) b.tabIndex = 0;
      else b?.removeAttribute('tabindex');
      return;
    }
    if (!d.open) return;
    d.dataset.closing = '';
    // Close once the exit animation ends (none, or 1 ms under reduced motion, closes at once).
    void Promise.allSettled(d.getAnimations().map((a) => a.finished)).then(() => {
      if (d.dataset.closing === undefined) return;
      delete d.dataset.closing;
      d.close();
    });
  }, [open]);

  return (
    <dialog
      ref={ref}
      data-placement={placement}
      aria-labelledby={`${id}-title`}
      aria-describedby={description ? `${id}-desc` : undefined}
      className={cx(BOX, placement === 'sheet' ? SHEET : CENTER, WIDTH[placement][size], className)}
      onCancel={(e) => {
        e.preventDefault(); // Esc: we animate the exit ourselves
        if (dismissible) onClose();
      }}
      // The browser closed it anyway (a second Esc closes a modal in Chromium); one that must stay open reopens.
      onClose={() => open && (dismissible ? onClose() : ref.current!.showModal())}
      // A click whose press and release both land outside the box hits the <dialog> itself: the backdrop.
      onPointerDown={(e) => (downOnBackdrop.current = e.target === e.currentTarget)}
      onClick={(e) => {
        if (dismissible && downOnBackdrop.current && e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full max-h-[inherit] flex-col gap-4 p-6">
        <h2 id={`${id}-title`} className="font-display text-xl font-bold">
          {title}
        </h2>
        {description && (
          <p id={`${id}-desc`} className="-mt-2 text-sm text-text-2">
            {description}
          </p>
        )}
        {/* Chromium puts focus on a box that scrolls; -m-1 p-1 keeps its ring off the text */}
        {children && (
          <div
            ref={body}
            className="-m-1 min-h-0 flex-1 overflow-auto p-1 focus-visible:outline-2 focus-visible:outline-accent-strong"
          >
            {children}
          </div>
        )}
        {footer && <div className="flex flex-wrap justify-end gap-2">{footer}</div>}
      </div>
    </dialog>
  );
}
