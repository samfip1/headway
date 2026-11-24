// The City Creator's tools (CITY-001, design spec §9): a rail down the left of the map.
import type { ReactNode } from 'react';
import type { Tool } from '@/features/editor/state';
import { cx } from '@/ui/cx';
import { Island, PRESS } from '../Game/HUD/Islands';

/** A square button, 44 px on touch, like the HUD's chips. */
const BUTTON =
  'inline-flex size-8 items-center justify-center rounded-pill outline-offset-1 focus-visible:outline-2 ' +
  'focus-visible:outline-accent-strong pointer-coarse:size-11';

const line = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinejoin: 'round',
  strokeLinecap: 'round',
} as const;

const TOOLS: { id: Tool; name: string; ready: boolean; glyph: ReactNode }[] = [
  {
    id: 'select',
    name: 'Select',
    ready: true,
    glyph: <path {...line} d="M6 3v13l3.5-3.5 2.5 5 2-1-2.5-5H16z" />,
  },
  { id: 'station', name: 'Station', ready: true, glyph: <circle {...line} cx={10} cy={10} r={5.5} /> },
  {
    id: 'water',
    name: 'Water',
    ready: true,
    glyph: <path {...line} d="M3 8c2.3-2 4.7 2 7 0s4.7 2 7 0M3 13c2.3-2 4.7 2 7 0s4.7 2 7 0" />,
  },
  {
    id: 'pan',
    name: 'Pan',
    ready: true,
    glyph: (
      <path
        {...line}
        d="M10 2.5v15M2.5 10h15M7.5 5 10 2.5 12.5 5M7.5 15l2.5 2.5 2.5-2.5M5 7.5 2.5 10 5 12.5M15 7.5l2.5 2.5-2.5 2.5"
      />
    ),
  },
];

export function ToolRail({ tool, onTool }: { tool: Tool; onTool: (t: Tool) => void }) {
  return (
    <Island
      dense
      role="toolbar"
      aria-label="Tools"
      aria-orientation="vertical"
      className="grid gap-1 self-start"
    >
      {TOOLS.map((t) => (
        <button
          key={t.id}
          type="button"
          aria-label={t.name}
          title={t.name}
          aria-pressed={t.id === tool}
          disabled={!t.ready}
          onClick={() => onTool(t.id)}
          className={cx(
            BUTTON,
            PRESS,
            t.id === tool && 'bg-surface-3 outline-2 outline-accent',
            !t.ready && 'pointer-events-none opacity-40',
          )}
        >
          <svg width={20} height={20} viewBox="0 0 20 20" aria-hidden>
            {t.glyph}
          </svg>
        </button>
      ))}
    </Island>
  );
}
