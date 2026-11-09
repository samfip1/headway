// The shortcut sheet (INPUT-006): `?` or the main menu's hint opens it. It lists the table in app/shortcuts.ts by
// context. Symbol keys carry their spoken name, since screen readers often skip punctuation.
import { type Shortcut, SHORTCUTS } from '@/app/shortcuts';
import { IS_MAC } from '@/app/useHotkeys';
import { Button } from '@/ui/Button';
import { Kbd } from '@/ui/Kbd';
import { Sheet } from '@/ui/Sheet';

const ALL: Shortcut[] = Object.values(SHORTCUTS);
const GROUPS = [...new Set(ALL.map((s) => s.group))];

/** How a key is drawn, and what it is called. Any other key is both. */
const NAMES: Record<string, [string, string]> = {
  ArrowLeft: ['←', 'Left arrow'],
  ArrowRight: ['→', 'Right arrow'],
  ArrowUp: ['↑', 'Up arrow'],
  ArrowDown: ['↓', 'Down arrow'],
  'shift+ArrowLeft': ['⇧ ←', 'Shift Left arrow'],
  'shift+ArrowRight': ['⇧ →', 'Shift Right arrow'],
  Escape: ['Esc', 'Escape'],
  'shift+Tab': ['⇧ Tab', 'Shift Tab'],
  '+': ['+', 'Plus'],
  '-': ['−', 'Minus'],
  '[': ['[', 'Left bracket'],
  ']': [']', 'Right bracket'],
  '?': ['?', 'Question mark'],
  'mod+z': IS_MAC ? ['⌘ Z', 'Command Z'] : ['Ctrl Z', 'Control Z'],
  'mod+shift+z': IS_MAC ? ['⇧ ⌘ Z', 'Shift Command Z'] : ['Ctrl ⇧ Z', 'Control Shift Z'],
};

function Key({ k }: { k: string }) {
  const [drawn, spoken] = NAMES[k] ?? [k, k];
  return (
    <Kbd className="min-w-5 py-0.5 text-center">
      <span aria-hidden>{drawn}</span>
      <span className="sr-only">{spoken}</span>
    </Kbd>
  );
}

export function ShortcutSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Keyboard shortcuts"
      footer={
        <Button kbd="Esc" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="grid gap-5">
        {GROUPS.map((group) => (
          <section key={group} className="grid gap-2">
            <h3 className="border-b border-hairline pb-1 text-sm font-semibold">{group}</h3>
            <dl className="grid grid-cols-[7rem_1fr] items-baseline gap-x-3 gap-y-2 text-sm">
              {ALL.filter((s) => s.group === group).map(({ does, keys, range }) => (
                <div key={does} className="contents">
                  <dt className="flex flex-wrap items-baseline gap-1">
                    {range ? (
                      <>
                        <Key k={keys[0]!} /> <span className="text-text-2">to</span> <Key k={keys.at(-1)!} />
                      </>
                    ) : (
                      keys.map((k) => <Key key={k} k={k} />)
                    )}
                  </dt>
                  <dd className="text-text-2">{does}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Sheet>
  );
}
