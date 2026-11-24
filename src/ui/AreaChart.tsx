// AreaChart (UI-021): small multiples of single-series area charts on one x axis, as inline SVG. Each series has its
// own panel and its own y scale (never two scales on one plot), in the accent: a 2 px line over a 10 % wash, hairline
// grid, labels in the text inks. A crosshair snaps to the nearest x under the pointer, or steps with the arrow keys
// once the chart has focus, and one tooltip lists every series there. "View as table" shows the same numbers as a
// table. Nothing animates, so there's nothing to turn off under reduced motion.
import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useRef, useState } from 'react';
import { cx } from './cx';

export interface Series {
  label: string;
  values: readonly number[];
}

/** `v` (a count) rounded up to a half step of its power of ten: 120 → 150, 300 → 300. 1 for none, so a flat zero
 *  sits on the baseline. */
export function niceMax(v: number): number {
  if (!(v > 0)) return 1;
  let step = 1;
  while (step * 10 <= v) step *= 10;
  return (Math.ceil((v / step) * 2) / 2) * step;
}

/**
 * The line through `ys` and the area under it to `base`, as SVG paths: points at `x(i)`, `y(v)`. One point has no
 * line to draw: its line is a lone move (the caller marks it with a dot) and its area is empty.
 */
export function areaPaths(
  ys: readonly number[],
  x: (i: number) => number,
  y: (v: number) => number,
  base: number,
): { line: string; area: string } {
  if (!ys.length) return { line: '', area: '' };
  const pts = ys.map((v, i) => `${x(i)},${y(v)}`);
  const line = `M${pts.join('L')}`;
  return ys.length < 2
    ? { line, area: '' }
    : { line, area: `${line}L${x(ys.length - 1)},${base}L${x(0)},${base}Z` };
}

const PANEL_H = 88;
const GAP = 20; // between panels, room for the next one's label
const LABEL_H = 18; // a panel's label above its plot
const AXIS_H = 22; // the x axis's labels
const LEFT = 44; // y tick labels
const RIGHT = 28; // half the last x label, centred under its point

interface Props {
  /** What the chart shows, for its accessible name. */
  title: string;
  /** How each x reads on the axis, in the tooltip and in the table's first column. */
  xLabels: readonly string[];
  /** The x axis's caption in the table. */
  xName: string;
  series: readonly Series[];
  className?: string;
}

export function AreaChart({ title, xLabels, xName, series, className }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, [table]);

  const n = xLabels.length;
  const plotW = Math.max(0, width - LEFT - RIGHT);
  const x = (i: number) => LEFT + (n < 2 ? plotW / 2 : (i / (n - 1)) * plotW);
  const height = series.length * (LABEL_H + PANEL_H) + (series.length - 1) * GAP + AXIS_H;
  const top = (k: number) => k * (LABEL_H + PANEL_H + GAP) + LABEL_H;
  // Fewer labels when they would crowd (about 56 px each, "Week 10"), counted back from the last
  const every = Math.max(1, Math.ceil((n * 56) / Math.max(plotW, 1)));

  const nearest = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const t = n < 2 ? 0 : Math.round(((e.clientX - r.left - LEFT) / plotW) * (n - 1));
    setAt(Math.min(n - 1, Math.max(0, t)));
  };
  const step = (e: KeyboardEvent<SVGSVGElement>) => {
    const d = { ArrowLeft: -1, ArrowRight: 1, Home: -n, End: n }[e.key];
    if (d === undefined) return;
    e.preventDefault();
    setAt((a) => Math.min(n - 1, Math.max(0, (a ?? n - 1) + d)));
  };

  return (
    <figure className={cx('grid gap-2', className)}>
      <div className="flex justify-end">
        <button
          type="button"
          className="rounded-sm px-1 text-xs text-text-2 underline underline-offset-2 hover:text-text-1"
          onClick={() => setTable(!table)}
        >
          {table ? 'View as chart' : 'View as table'}
        </button>
      </div>
      {table ? (
        <table className="w-full text-sm tabular-nums">
          <caption className="sr-only">{title}</caption>
          <thead className="text-xs text-text-3">
            <tr>
              <th scope="col" className="py-1 text-left font-normal">
                {xName}
              </th>
              {series.map((s) => (
                <th key={s.label} scope="col" className="py-1 text-right font-normal">
                  {s.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {xLabels.map((l, i) => (
              <tr key={l} className="border-t border-hairline">
                <th scope="row" className="py-1 text-left font-normal text-text-2">
                  {l}
                </th>
                {series.map((s) => (
                  <td key={s.label} className="py-1 text-right">
                    {s.values[i]!.toLocaleString()}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div ref={box} className="relative">
          {width > 0 && (
            <svg
              role="img"
              aria-label={`${title}. Arrow keys step through it; View as table has every number.`}
              tabIndex={0}
              width={width}
              height={height}
              className="block touch-pan-y rounded-sm focus-visible:outline-2 focus-visible:outline-accent-strong"
              onPointerMove={nearest}
              onPointerDown={nearest}
              onPointerLeave={() => setAt(null)}
              onFocus={() => setAt((a) => a ?? n - 1)}
              onBlur={() => setAt(null)}
              onKeyDown={step}
            >
              {series.map((s, k) => {
                const max = niceMax(Math.max(0, ...s.values));
                const y0 = top(k);
                const base = y0 + PANEL_H;
                const y = (v: number) => base - (v / max) * PANEL_H;
                const { line, area } = areaPaths(s.values, x, y, base);
                return (
                  <g key={s.label}>
                    <text x={0} y={y0 - 6} className="fill-text-2 text-xs">
                      {s.label}
                    </text>
                    <line x1={LEFT} x2={LEFT + plotW} y1={y0} y2={y0} className="stroke-hairline" />
                    <line x1={LEFT} x2={LEFT + plotW} y1={base} y2={base} className="stroke-hairline" />
                    <text
                      x={LEFT - 6}
                      y={y0 + 4}
                      textAnchor="end"
                      className="fill-text-3 text-xs tabular-nums"
                    >
                      {max.toLocaleString()}
                    </text>
                    <text
                      x={LEFT - 6}
                      y={base + 4}
                      textAnchor="end"
                      className="fill-text-3 text-xs tabular-nums"
                    >
                      0
                    </text>
                    {area && <path d={area} className="fill-accent/10" />}
                    {s.values.length > 1 ? (
                      <path
                        d={line}
                        className="fill-none stroke-accent"
                        strokeWidth={2}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    ) : (
                      <circle cx={x(0)} cy={y(s.values[0] ?? 0)} r={4} className="fill-accent" />
                    )}
                    {at !== null && (
                      <circle
                        cx={x(at)}
                        cy={y(s.values[at]!)}
                        r={5}
                        strokeWidth={2}
                        className="fill-accent stroke-surface-2"
                      />
                    )}
                  </g>
                );
              })}
              {xLabels.map(
                (l, i) =>
                  (n - 1 - i) % every === 0 && (
                    <text
                      key={l}
                      x={x(i)}
                      y={height - 6}
                      textAnchor="middle"
                      className="fill-text-3 text-xs tabular-nums"
                    >
                      {l}
                    </text>
                  ),
              )}
              {at !== null && (
                <line
                  x1={x(at)}
                  x2={x(at)}
                  y1={top(0)}
                  y2={height - AXIS_H}
                  className="pointer-events-none stroke-text-3"
                />
              )}
            </svg>
          )}
          {at !== null && (
            <div
              aria-hidden
              className="pointer-events-none absolute top-5 grid gap-1 rounded-sm bg-surface-3 px-2 py-1.5 text-xs shadow-e2"
              style={x(at) > width / 2 ? { right: width - x(at) + 8 } : { left: x(at) + 8 }}
            >
              <span className="text-text-2">{xLabels[at]}</span>
              {series.map((s) => (
                <span key={s.label} className="flex items-center gap-1.5 whitespace-nowrap">
                  <span className="h-0.5 w-3 rounded-full bg-accent" />
                  <strong className="font-semibold text-text-1 tabular-nums">
                    {s.values[at]!.toLocaleString()}
                  </strong>
                  <span className="text-text-2">{s.label}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </figure>
  );
}
