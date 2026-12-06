// A line's colour and pattern as a short horizontal stroke (DESIGN-005): the map draws lines with setLineDash
// (CANVAS-006); this is the same pattern in SVG, for the line strip and the gallery.
import { LINE_PATTERNS } from '@/render/line-styles';

/** A short swatch's length, in pattern units: two periods of the longest pattern (Orchid's 44). */
export const SWATCH = 84;

/** `slot` is 0-based (line 1 is slot 0); `length` is in the same units as the 7-unit stroke and 24-unit height. */
export function LineSwatch({
  slot,
  length = 200,
  className,
}: {
  slot: number;
  length?: number;
  className?: string;
}) {
  const p = LINE_PATTERNS[slot]!;
  const y = 12;
  const colour = `var(--line-${slot + 1})`;
  const [x1, x2] = [6, length - 6];
  return (
    <svg viewBox={`0 0 ${length} 24`} className={className} aria-hidden>
      {p.double ? (
        <g stroke={colour} strokeWidth={2.5} strokeLinecap="round">
          <line x1={x1} x2={x2} y1={y - 3} y2={y - 3} />
          <line x1={x1} x2={x2} y1={y + 3} y2={y + 3} />
        </g>
      ) : (
        <line
          x1={x1}
          x2={x2}
          y1={y}
          y2={y}
          stroke={colour}
          strokeWidth={7}
          strokeLinecap="round"
          strokeDasharray={p.dash.length ? p.dash.map((d) => d || 0.01).join(' ') : undefined}
        />
      )}
      {p.ticks && (
        <path
          stroke={colour}
          strokeWidth={2}
          d={Array.from(
            { length: Math.floor((x2 - x1) / 10) },
            (_, i) => `M${x1 + 4 + i * 10} ${y - 7}v14`,
          ).join('')}
        />
      )}
    </svg>
  );
}
