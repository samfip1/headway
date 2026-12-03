// The top bar's Validate (CITY-005): a count of what stops the map being played or saved, and a popover listing it.
// A problem with one station or water area is a button that picks it, so the inspector shows it and says what's wrong.
import type { Problem } from '@/features/editor/validate';
import type { Selection } from '@/features/editor/state';
import { Button } from '@/ui/Button';
import { Popover } from '@/ui/Popover';

interface Props {
  /** null while the latest edit is being checked. */
  problems: readonly Problem[] | null;
  onPick: (s: Selection) => void;
}

export function ValidationList({ problems, onPick }: Props) {
  const n = problems?.length ?? 0;
  return (
    <Popover
      label="Map check"
      className="w-80"
      trigger={
        <Button size="sm">
          Validate
          {n > 0 && (
            <>
              {' '}
              <span className="font-semibold text-danger tabular-nums">{n}</span>
              <span className="sr-only"> to fix</span>
            </>
          )}
        </Button>
      }
    >
      {problems === null ? (
        <p className="text-text-2">Checking the map…</p>
      ) : n === 0 ? (
        <p>Nothing to fix. The map can be played and saved.</p>
      ) : (
        <>
          <p className="mb-2 text-text-2">Fix these to play or save the map:</p>
          <ul className="grid gap-1">
            {problems.map((p) => (
              <li key={p.message}>
                {p.pick ? (
                  <button
                    type="button"
                    className="w-full rounded-sm px-2 py-1 text-left hover:bg-surface-3 focus-visible:outline-2 focus-visible:outline-accent-strong pointer-coarse:min-h-11"
                    onClick={(e) => {
                      onPick(p.pick!);
                      e.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover();
                    }}
                  >
                    {p.message}
                  </button>
                ) : (
                  <p className="px-2 py-1">{p.message}</p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Popover>
  );
}
