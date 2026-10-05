// Tooltip (UI-004, design spec §6): a manual popover shown --delay-tooltip (400 ms) after hover or keyboard focus,
// fading in over --dur-fast, and hidden at once on leave, blur or Esc. It describes its trigger through aria-describedby, so it is read even while hidden.
import { cloneElement, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { cssMs } from './cx';
import { Kbd } from './Kbd';
import { positionNear, type Side } from './place';

export interface TooltipProps {
  content: ReactNode;
  /** A key hint shown after the text. */
  kbd?: string;
  side?: Side;
  /** One focusable element, e.g. a Button. */
  children: ReactElement<{ 'aria-describedby'?: string }>;
}

export function Tooltip({ content, kbd, side = 'top', children }: TooltipProps) {
  const id = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [open, setOpen] = useState(false);

  const show = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), cssMs('--delay-tooltip'));
  };
  const hide = () => {
    clearTimeout(timer.current);
    setOpen(false);
  };

  useEffect(() => {
    const el = tip.current;
    const at = anchor.current?.firstElementChild;
    if (!open || !el || !at) return;
    el.showPopover();
    const place = () => positionNear(at, el, side);
    place();
    addEventListener('scroll', place, true);
    addEventListener('resize', place);
    return () => {
      removeEventListener('scroll', place, true);
      removeEventListener('resize', place);
      if (el.matches(':popover-open')) el.hidePopover();
    };
  }, [open, side]);

  // Esc hides it, and also cancels one that is still waiting out the delay.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      clearTimeout(timer.current);
      setOpen(false);
    };
    addEventListener('keydown', onKey);
    return () => {
      removeEventListener('keydown', onKey);
      clearTimeout(timer.current);
    };
  }, []);

  const describedBy = [children.props['aria-describedby'], id].filter(Boolean).join(' ');
  return (
    <span
      ref={anchor}
      className="inline-flex"
      onPointerEnter={(e) => e.pointerType !== 'touch' && show()}
      onPointerLeave={hide}
      onFocus={(e) => e.target.matches(':focus-visible') && show()}
      onBlur={hide}
    >
      {cloneElement(children, { 'aria-describedby': describedBy })}
      <div
        ref={tip}
        id={id}
        role="tooltip"
        popover="manual"
        // `flex` only while open: a display utility would override the closed popover's display:none.
        className="fixed inset-auto m-0 max-w-64 items-center gap-2 [&:popover-open]:flex animate-[fade-in_var(--dur-fast)_var(--ease-standard)] rounded-sm border-0 bg-text-1 px-2 py-1 text-xs text-land shadow-e2"
      >
        {content}
        {kbd && <Kbd>{kbd}</Kbd>}
      </div>
    </span>
  );
}
