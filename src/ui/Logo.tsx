// The logo lockup (UI-012): a station ring and the name in the display face. With `entrance`, the ring draws
// itself (a stroke-dashoffset animation over --dur-epic) and then its centre lights; reduced motion makes it instant.
import { cx } from './cx';

export function Logo({ entrance = false, className }: { entrance?: boolean; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-[0.25em] font-display font-bold', className)}>
      <svg viewBox="0 0 24 24" aria-hidden className="size-[0.8em] shrink-0">
        <circle
          cx={12}
          cy={12}
          r={9}
          fill="none"
          stroke="currentColor"
          strokeWidth={3.5}
          strokeLinecap="round" // no seam where the dash meets itself
          pathLength={1}
          strokeDasharray="1 1"
          transform="rotate(-90 12 12)"
          className={cx(entrance && 'animate-[draw_var(--dur-epic)_var(--ease-enter)_both]')}
        />
        <circle
          cx={12}
          cy={12}
          r={3.5}
          className={cx(
            'fill-accent',
            entrance &&
              'animate-[fade-in_var(--dur-fade)_var(--ease-enter)_both] [animation-delay:var(--dur-epic)]',
          )}
        />
      </svg>
      Linesmith
    </span>
  );
}
