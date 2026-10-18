// The line strip (UI-008, design spec §9 B): one chip per line slot in this game. A line in use shows its numeral
// and pattern; choosing it selects the line (the map highlights it) and opens a popover with its stops, its trains
// and "Delete line". A free slot shows a hollow ring in its colour; a locked one a padlock, and how to earn it.
// Keys: 1–7 select a line, Esc clears the selection, Delete (or Backspace) asks to delete the selected line.
import { useState } from 'react';
import { useGame, useHud } from '@/app/GameContext';
import { useShortcuts } from '@/app/shortcuts';
import { LINE_NAMES } from '@/render/line-styles';
import type { Id } from '@/sim/types';
import { Button } from '@/ui/Button';
import { LockGlyph } from '@/ui/Card';
import { cx } from '@/ui/cx';
import { Dialog } from '@/ui/Dialog';
import { LineSwatch, SWATCH } from '@/ui/LineSwatch';
import { Popover } from '@/ui/Popover';
import { Tooltip } from '@/ui/Tooltip';
import { CHIP, Island, PRESS } from './Islands';
import { panelId } from './PanelToggle';

const SLOT = cx(
  CHIP,
  'group-data-[layout=portrait]/hud:w-full group-data-[layout=portrait]/hud:flex-col',
  'group-data-[layout=portrait]/hud:gap-0.5 group-data-[layout=portrait]/hud:px-1',
);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function LineStrip({
  selected,
  onSelect,
  hidden,
}: {
  selected: Id | null;
  onSelect: (line: Id | null) => void;
  hidden: boolean;
}) {
  const game = useGame();
  const lines = useHud((s) => s.lines);
  const owned = useHud((s) => s.owned.lines);
  const cap = useHud((s) => s.lineCap);
  // The line being confirmed for deletion; kept while the dialog animates out, so its title doesn't go blank.
  const [doomed, setDoomed] = useState<{ id: Id; n: number; open: boolean } | null>(null);
  const confirm = (id: Id) => {
    const l = lines.find((x) => x.id === id);
    if (l) setDoomed({ id, n: l.slot + 1, open: true });
  };
  const cancel = () => setDoomed((d) => d && { ...d, open: false });
  const askDelete = () => {
    if (selected !== null) confirm(selected);
  };

  useShortcuts({
    selectLine: (e) => {
      const l = lines.find((x) => x.slot === Number(e.key) - 1);
      if (l) onSelect(l.id);
    },
    // Only while a line is selected, so Esc otherwise reaches the pause menu. Not from inside a popover or
    // dialog: the hotkeys leave that Esc to close it.
    ...(selected !== null && { cancel: () => onSelect(null) }),
    deleteLine: askDelete,
  });

  const remove = () => {
    if (!doomed) return;
    game.queue({ t: 'line.delete', line: doomed.id });
    onSelect(null);
    cancel();
  };

  return (
    <>
      <Island id={panelId('lines')} hidden={hidden} dense>
        {/* In portrait the chips share the bar's width, each a numeral over its mark */}
        <div
          role="group"
          aria-label="Lines"
          className="flex flex-wrap items-center gap-1 group-data-[layout=portrait]/hud:grid group-data-[layout=portrait]/hud:grid-cols-[repeat(auto-fit,minmax(2.75rem,1fr))]"
        >
          {Array.from({ length: cap }, (_, slot) => {
            const n = slot + 1;
            const name = LINE_NAMES[slot];
            const line = lines.find((l) => l.slot === slot);
            if (line) {
              const on = line.id === selected;
              return (
                <Popover
                  key={slot}
                  label={`Line ${n}, ${name}`}
                  side="top"
                  trigger={
                    <button
                      type="button"
                      aria-label={`Line ${n}, ${name}`}
                      aria-pressed={on}
                      onClick={() => onSelect(line.id)}
                      className={cx(SLOT, PRESS, on && 'bg-surface-3 outline-2 outline-accent')}
                    >
                      {n}
                      <LineSwatch slot={slot} length={SWATCH} className="h-2.5 w-6 lg:w-9" />
                    </button>
                  }
                >
                  <div className="grid gap-3">
                    <div>
                      <p className="font-medium">
                        Line {n}, {name}
                      </p>
                      <p className="text-text-2">
                        {plural(line.stops, 'stop')}, {plural(line.trains, 'train')}
                      </p>
                    </div>
                    <Button variant="danger" size="sm" onClick={() => confirm(line.id)}>
                      Delete line
                    </Button>
                  </div>
                </Popover>
              );
            }
            if (slot < owned)
              return (
                <span key={slot} className={cx(SLOT, 'text-text-2')}>
                  {n}
                  <span
                    aria-hidden
                    className="size-2.5 rounded-full border-2"
                    style={{ borderColor: `var(--line-${n})` }}
                  />
                  <span className="sr-only">free</span>
                </span>
              );
            return (
              <Tooltip key={slot} content="Earn more lines from weekly upgrades">
                <button
                  type="button"
                  aria-disabled
                  aria-label={`Line ${n}, locked`}
                  data-stock={slot === owned ? 'lines' : undefined} // where a new line lands (UI-011)
                  className={cx(SLOT, 'cursor-not-allowed text-text-3')}
                >
                  {n}
                  <LockGlyph className="size-3" />
                </button>
              </Tooltip>
            );
          })}
        </div>
      </Island>
      {/* Outside the island, so it doesn't inherit the HUD's text styles */}
      <Dialog
        open={!!doomed?.open}
        onClose={cancel}
        size="sm"
        title={`Delete line ${doomed?.n ?? ''}?`}
        description="Its trains finish the stretch they are on and let their passengers off. The line, its trains and their carriages go back to your stock."
        footer={
          <>
            <Button onClick={cancel}>Cancel</Button>
            <Button variant="danger" onClick={remove}>
              Delete line
            </Button>
          </>
        }
      />
    </>
  );
}
