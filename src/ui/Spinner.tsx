import { cx } from './cx';

/** Busy indicator: a train-length segment running round a loop line. Sized by the parent's `[&_svg]` rule. */
export function Spinner({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      fill="none"
      stroke="currentColor"
      strokeWidth={3}
      className={cx('animate-spin reduced:animate-none', className)}
    >
      <circle cx={12} cy={12} r={8.5} opacity={0.25} />
      {/* a quarter of the 53.4 circumference, square-ended like a carriage */}
      <circle cx={12} cy={12} r={8.5} strokeDasharray="13.35 40.06" />
    </svg>
  );
}
