// Zen's controls (MODE-002, product spec F5): the station tool and its symbol, and how many passengers come, from
// none to twice the mode's pace. They sit under the speed control, in its island.
import { useState } from 'react';
import { useGame } from '@/app/GameContext';
import type { ZenOp, ZenTool } from '@/input/tools/zen-station';
import { SYMBOLS } from '@/sim/city';
import { DISTRICT_NAMES } from '@/sim/names';
import type { Symbol as Kind } from '@/sim/types';
import { Segmented } from '@/ui/Segmented';
import { Slider } from '@/ui/Slider';
import { Symbol } from '@/ui/Symbol';

const OPS = [
  { value: 'off', label: 'Off' },
  { value: 'add', label: 'Add' },
  { value: 'move', label: 'Move' },
  { value: 'remove', label: 'Remove' },
] as const satisfies readonly { value: ZenOp; label: string }[];
export const KINDS = SYMBOLS.map((s) => ({
  value: s,
  label: <Symbol kind={s} size={16} label={DISTRICT_NAMES[s]} />,
}));

export function ZenPanel({ tool }: { tool: ZenTool }) {
  const game = useGame();
  const [op, setOp] = useState(tool.op);
  const [kind, setKind] = useState(tool.symbol);
  const [demand, setDemand] = useState(() => Math.round((game.world.zenDemand ?? 1) * 100));
  return (
    <div className="grid w-72 max-w-full gap-3 px-1.5 pt-3 pb-1.5 group-data-[layout=portrait]/hud:w-full">
      <Segmented
        label="Stations"
        options={OPS}
        value={op}
        onChange={(v) => {
          tool.set({ op: v });
          setOp(v);
        }}
      />
      {op === 'add' && (
        <Segmented<Kind>
          label="Kind of station"
          hideLabel
          options={KINDS}
          value={kind}
          onChange={(v) => {
            tool.set({ symbol: v });
            setKind(v);
          }}
          className="[&_label]:px-1"
        />
      )}
      <Slider
        label="Passengers"
        min={0}
        max={200}
        step={10}
        value={demand}
        format={(v) => (v ? `${v} %` : 'None')}
        onChange={(v) => {
          setDemand(v);
          game.queue({ t: 'zen.demand', scale: v / 100 });
        }}
      />
    </div>
  );
}
