// The upgrade choice (UI-011, design spec §9 D): at each week's end, or in Endless every so many deliveries. It is open while the world waits for a pick, and there is no
// way out but choosing: Esc does nothing. Keys 1 and 2 choose, and focus starts on the first card. The chosen card
// flies to where the upgrade lands (its dock item, or the next line slot), and then the pick is queued, which
// resumes the game and closes the modal.
import { useEffect, useRef, useState } from 'react';
import { useGame, useHud } from '@/app/GameContext';
import { reducedMotion } from '@/app/nav';
import { SHORTCUTS } from '@/app/shortcuts';
import { OFFER_AMOUNTS, UPGRADE_AUTO_PICK_S, WEEKLY_FREE_LOCOS } from '@/content/balance';
import type { Game } from '@/engine/game';
import { useSettings } from '@/persist/settings';
import { LINE_NAMES } from '@/render/line-styles';
import { OFFER_RESOURCE } from '@/sim/progression';
import type { CityConfig, OfferKind } from '@/sim/types';
import { CARD } from '@/ui/Card';
import { cssMs, cssVar, cx } from '@/ui/cx';
import { Dialog } from '@/ui/Dialog';
import { Kbd } from '@/ui/Kbd';
import { LineSwatch, SWATCH } from '@/ui/LineSwatch';
import { Symbol } from '@/ui/Symbol';
import { itemsFor } from './HUD/Dock';

const KEYS: readonly string[] = SHORTCUTS.upgrade.keys;

/** A copy of `card` flies to `to` and shrinks into it; a plain fade under reduced motion. Resolves when done. */
async function fly(card: HTMLElement, to: Element | null | undefined): Promise<void> {
  const a = card.getBoundingClientRect();
  const b = to?.getBoundingClientRect();
  const ghost = card.cloneNode(true) as HTMLElement;
  // Fixed inside the <dialog>, so it stays in the top layer but isn't clipped by the dialog's scroll box.
  Object.assign(ghost.style, {
    position: 'fixed',
    inset: 'auto',
    left: `${a.left}px`,
    top: `${a.top}px`,
    width: `${a.width}px`,
    height: `${a.height}px`,
    margin: '0',
    animation: 'none',
    pointerEvents: 'none',
  });
  card.closest('dialog')!.append(ghost);
  card.style.visibility = 'hidden';
  const plain = reducedMotion() || !b;
  const dx = b ? b.left + b.width / 2 - (a.left + a.width / 2) : 0;
  const dy = b ? b.top + b.height / 2 - (a.top + a.height / 2) : 0;
  const s = b ? Math.min(b.width / a.width, b.height / a.height) : 1;
  try {
    await ghost.animate(
      plain
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [{ transform: 'none' }, { transform: `translate(${dx}px, ${dy}px) scale(${s})`, opacity: 0.3 }],
      { duration: cssMs(plain ? '--dur-fade' : '--dur-slow'), easing: cssVar('--ease-exit') },
    ).finished;
  } finally {
    ghost.remove();
  }
}

function choose(game: Game, pick: 0 | 1, busy: { current: boolean }): void {
  const kind = game.hud.getSnapshot().offer?.options[pick];
  if (!kind || busy.current) return;
  busy.current = true;
  const card = document.querySelectorAll<HTMLElement>('[data-offer]')[pick]!;
  const landing = OFFER_RESOURCE[kind];
  // Its dock item or line slot, or on phones the button of the closed panel that holds it
  const to = [`[data-stock="${landing}"]`, `[data-stock-tab~="${landing}"]`]
    .map((s) => document.querySelector(`[data-hud] ${s}`))
    .find((el) => el?.getClientRects().length);
  void fly(card, to).finally(() => {
    busy.current = false;
    game.queue({ t: 'upgrade.choose', pick });
  });
}

/**
 * The countdown for the "choose after 10 s" setting (D-93). It always takes card 1 and says so, so nothing is picked
 * behind the player's back. One timer picks and another counts down, so a test can jump the clock in one go.
 */
function AutoPick({ game, busy }: { game: Game; busy: { current: boolean } }) {
  const [left, setLeft] = useState(UPGRADE_AUTO_PICK_S);
  useEffect(() => {
    const pick = setTimeout(() => choose(game, 0, busy), UPGRADE_AUTO_PICK_S * 1000);
    const count = setInterval(() => setLeft((n) => Math.max(1, n - 1)), 1000);
    return () => {
      clearTimeout(pick);
      clearInterval(count);
    };
  }, [game, busy]);
  return <span className="tabular-nums">, or card 1 is taken in {left} s</span>;
}

export function UpgradeModal({ crossingSkin }: { crossingSkin: CityConfig['crossingSkin'] }) {
  const game = useGame();
  const offer = useHud((s) => s.offer);
  const week = useHud((s) => s.week);
  const ridership = useHud((s) => s.ridership);
  // Endless: the deliveries that earned it, read only while an offer is up so the score doesn't re-render this
  const at = useHud((s) => (s.offer && s.ridership ? s.score : null));
  const inv = useHud((s) => s.inv);
  const owned = useHud((s) => s.owned);
  const cap = useHud((s) => s.lineCap);
  const busy = useRef(false);
  const autoPick = useSettings((s) => s.autoPickUpgrade);
  // The last offer stays on the cards while the modal closes.
  const [shown, setShown] = useState(offer);
  if (offer && offer !== shown) setShown(offer);
  const [earned, setEarned] = useState(at);
  if (at !== null && at !== earned) setEarned(at);

  useEffect(() => {
    if (!offer) return;
    // The Dialog child has opened it by now. Chromium doesn't focus the first card by itself.
    document.querySelector<HTMLElement>('[data-offer]')?.focus();
    // On the window: the keys work wherever focus is, even after a click on the dialog's background.
    const onKey = (e: KeyboardEvent) => {
      const pick = KEYS.indexOf(e.key);
      if (pick < 0) return;
      e.preventDefault();
      choose(game, pick as 0 | 1, busy);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [offer, game]);

  const items = itemsFor(crossingSkin);
  const card = (kind: OfferKind) => {
    const n = OFFER_AMOUNTS[kind];
    if (kind === 'line') {
      const slot = owned.lines;
      return {
        icon: <LineSwatch slot={slot} length={SWATCH} className="h-4 w-14" />,
        title: `Line ${slot + 1}, ${LINE_NAMES[slot]}`,
        does: 'One more line to build',
      };
    }
    const item = items.find((i) => i.kind === OFFER_RESOURCE[kind])!;
    return {
      icon: <Symbol kind={item.glyph} size={28} />,
      title: n === 1 ? item.one : `${n} ${item.name.toLowerCase()}`,
      does: item.does,
    };
  };
  const locos = `+${WEEKLY_FREE_LOCOS} locomotive${WEEKLY_FREE_LOCOS === 1 ? '' : 's'} added`;

  return (
    <Dialog
      open={!!offer}
      onClose={() => {}}
      dismissible={false}
      title={ridership ? `${(earned ?? 0).toLocaleString()} delivered` : `Week ${week - 1} complete`}
    >
      <div className="grid gap-5">
        <p className="flex items-center gap-2 text-sm">
          <Symbol kind="loco" className="text-text-2" />
          {locos}
        </p>
        <div className="grid gap-2">
          <p className="text-sm text-text-2">
            Choose one
            {offer && autoPick && <AutoPick key={`${week}-${earned}`} game={game} busy={busy} />}
          </p>
          {/* p-1 keeps the focus ring clear of the dialog's scroll box */}
          <div className="-m-1 grid grid-cols-2 gap-3 p-1">
            {shown?.options.map((kind, i) => {
              const { icon, title, does } = card(kind);
              return (
                <button
                  key={`${week}-${earned}-${i}`} // a new offer's cards are new elements, so they flip in again
                  type="button"
                  data-offer={kind}
                  aria-keyshortcuts={KEYS[i]}
                  onClick={() => choose(game, i as 0 | 1, busy)}
                  style={{ animationDelay: `calc(var(--dur-stagger) * ${i})` }}
                  className={cx(
                    CARD,
                    'cursor-pointer grid-rows-[auto_auto_1fr_auto] justify-items-center hover:shadow-e2',
                    'outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent-strong',
                    'animate-[card-flip_var(--dur-base)_var(--ease-enter)_both,fade-in_var(--dur-fade)_var(--ease-enter)_both]',
                  )}
                >
                  <span className="flex h-8 items-center text-text-2">{icon}</span>
                  <span className="text-center font-semibold">{title}</span>
                  <span className="text-center text-sm text-text-2">{does}</span>
                  <Kbd>{KEYS[i]}</Kbd>
                </button>
              );
            })}
          </div>
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-text-2 tabular-nums">
          You have
          {items.map((i) => (
            <span key={i.kind} className="inline-flex items-center gap-1">
              <Symbol kind={i.glyph} size={16} label={i.name} />
              {inv[i.kind]}
            </span>
          ))}
          <span>
            and {owned.lines} of {cap} lines
          </span>
        </p>
      </div>
    </Dialog>
  );
}
