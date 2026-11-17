// A challenge's objective on the HUD (DAILY-002): how much of it is done, in words and as a bar under them. Only
// challenge runs have one.
import { useHud } from '@/app/GameContext';
import { Island } from './Islands';

export function ObjectiveChip() {
  const o = useHud((s) => s.objective);
  if (!o) return null;
  return (
    <Island className="grid min-h-10 content-center gap-1 text-sm whitespace-nowrap tabular-nums pointer-coarse:min-h-11">
      <span>{o.label}</span>
      <span aria-hidden className="h-1 overflow-hidden rounded-pill bg-surface-2">
        <span className="block h-full bg-accent" style={{ width: `${o.progress * 100}%` }} />
      </span>
    </Island>
  );
}
