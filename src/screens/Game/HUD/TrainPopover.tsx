// The train popover (INPUT-007, design spec §10 "Tap a train", FR-TRAIN-02/04): opened by a tap on a train, it
// sits by the train and follows it. It shows the line, riders and seats, takes carriages off and puts them on, and
// sends the train back to the depot. It also switches the train between standard and bullet (TRAIN-006), and moves
// it to another line (INPUT-008): the move happens at its next stop, and until then the popover says so. Like the UI Popover it is an `auto` popover, so a click elsewhere or Esc
// closes it; it closes itself when the train leaves the world.
import { type RefObject, useEffect, useRef, useState } from 'react';
import { play } from '@/audio/engine';
import { useGame, useHud } from '@/app/GameContext';
import type { Camera } from '@/render/camera';
import { LINE_NAMES } from '@/render/line-styles';
import { LOCO_CAPACITY } from '@/content/balance';
import { trainCapacity } from '@/sim/boarding';
import { trainPos } from '@/sim/trains';
import { dist2 } from '@/sim/geometry';
import type { Id, World } from '@/sim/types';
import { Button, IconButton } from '@/ui/Button';
import { cx } from '@/ui/cx';
import { LineSwatch, SWATCH } from '@/ui/LineSwatch';
import { Segmented } from '@/ui/Segmented';
import { FOCUSABLE } from '@/ui/Popover';
import { placeNear } from '@/ui/place';

/** CSS px around the train's centre that the popover keeps clear of. */
const CLEAR = 16;

interface Shown {
  slot: number | null; // the line's slot; null when it isn't on one
  leaving: boolean; // on its way to the depot
  bullet: boolean;
  moving: number | null; // the slot of the line it changes to at its next stop
  others: { id: Id; slot: number }[]; // the lines it can move to, in slot order
  riders: number;
  seats: number;
  cars: number;
}

/** What the popover shows for train `id`, or null once it has gone. */
function read(w: Readonly<World>, id: Id): Shown | null {
  const t = w.trains.find((x) => x.id === id);
  if (!t) return null;
  const line = w.lines.find((l) => l.id === (t.line ?? t.rejoin));
  const p = t.pending;
  const to = p?.kind === 'move' ? w.lines.find((l) => l.id === p.line) : undefined;
  return {
    slot: line?.slot ?? null,
    leaving: !to && (p?.kind === 'remove' || !line),
    bullet: t.kind === 'bullet',
    moving: to?.slot ?? null,
    others: w.lines
      .filter((l) => l !== line)
      .map((l) => ({ id: l.id, slot: l.slot }))
      .sort((a, b) => a.slot - b.slot),
    riders: t.riders.length,
    seats: trainCapacity(t),
    cars: t.cars,
  };
}

export function TrainPopover({
  train,
  camera,
  canvas,
  onClose,
}: {
  train: Id;
  camera: RefObject<Camera | null>;
  canvas: RefObject<HTMLCanvasElement | null>;
  onClose(): void;
}) {
  const game = useGame();
  const free = useHud((s) => s.inv.cars);
  const panel = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(() => read(game.world, train));
  const [refused, setRefused] = useState<string | null>(null);
  const live = () => game.world.trains.find((t) => t.id === train);

  useEffect(() => {
    const el = panel.current!;
    let key = '';
    // Every frame: follow the train, and re-render only when what it shows has changed.
    const follow = () => {
      const w = game.world;
      const t = w.trains.find((x) => x.id === train);
      const next = read(w, train);
      const cam = camera.current;
      if (!t || !next || !cam || !canvas.current) return onClose(); // back in the depot
      const box = canvas.current.getBoundingClientRect();
      const p = cam.worldToScreen(trainPos(w, t), { x: 0, y: 0 });
      const doc = document.documentElement;
      const at = placeNear(
        { x: box.left + p.x - CLEAR, y: box.top + p.y - CLEAR, width: 2 * CLEAR, height: 2 * CLEAR },
        { width: el.offsetWidth, height: el.offsetHeight },
        'top',
        { width: doc.clientWidth, height: doc.clientHeight },
      );
      el.style.left = `${at.x}px`;
      el.style.top = `${at.y}px`;
      const k = JSON.stringify(next);
      if (k !== key) {
        key = k;
        setShown(next);
      }
      frame = requestAnimationFrame(follow);
    };
    // Shown a frame after the tap: shown while the tap's pointerup is still going, that same pointerup would
    // light-dismiss it (Chromium)
    let frame = requestAnimationFrame(() => {
      el.showPopover();
      follow();
      (el.querySelector<HTMLElement>(FOCUSABLE) ?? el).focus();
    });
    return () => cancelAnimationFrame(frame);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- one train per mount: GameScreen keys it
  }, []);

  const detach = () => {
    const before = live()?.cars;
    game.queue({ t: 'car.remove', train });
    const no = live()?.cars === before; // applied at once (engine/game.ts), so a refusal shows straight away
    if (no) play('invalid');
    setRefused(no ? 'Train is too full to detach a carriage' : null);
  };
  const attach = () => {
    game.queue({ t: 'car.add', train });
    setRefused(null);
  };
  const setKind = (kind: 'standard' | 'bullet') => {
    game.queue({ t: 'train.kind', train, kind });
    setShown(read(game.world, train)); // now, not next frame: the radio is controlled
    const t = live();
    const no = !!t && (t.kind ?? 'standard') !== kind;
    if (no) play('invalid');
    setRefused(
      !no
        ? null
        : t.riders.length > LOCO_CAPACITY
          ? 'Too many riders aboard for a bullet train'
          : 'No carriage left for a bullet train',
    );
  };
  /** Onto line `id` at its next stop, coming in at that line's stop nearest the train now. */
  const moveTo = (id: Id) => {
    const w = game.world;
    const t = live();
    const l = w.lines.find((x) => x.id === id);
    if (!t || !l) return;
    const at = trainPos(w, t);
    const d = (s: Id) => dist2(w.stations.find((x) => x.id === s)!.pos, at);
    game.queue({ t: 'train.move', train, line: id, near: l.stops.reduce((a, b) => (d(b) < d(a) ? b : a)) });
    setShown(read(w, train));
    setRefused(null);
  };
  const toDepot = () => {
    game.queue({ t: 'train.remove', train });
    onClose();
  };

  const name = shown?.slot != null ? `Line ${shown.slot + 1}, ${LINE_NAMES[shown.slot]}` : null;
  return (
    <div
      ref={panel}
      popover="auto"
      role="dialog"
      aria-label={`${shown?.bullet ? 'Bullet train' : 'Train'}${name ? ` on ${name}` : ''}`}
      tabIndex={-1}
      data-train-popover
      onToggle={(e) => e.newState === 'closed' && onClose()}
      className="fixed inset-auto m-0 grid w-60 max-w-[calc(100vw-1rem)] gap-2 rounded-lg border border-hairline bg-surface-2 p-3 text-sm text-text-1 shadow-e2 outline-none"
    >
      {shown && (
        <>
          <p className="flex items-center gap-2 font-medium">
            {shown.slot != null && <LineSwatch slot={shown.slot} length={SWATCH} className="h-2.5 w-9" />}
            {shown.leaving ? 'Going back to the depot' : name}
          </p>
          <p className="text-text-2 tabular-nums">
            {shown.riders} on board, {shown.seats} seats
          </p>
          <div className="flex items-center gap-2">
            <span className="flex-1">Type</span>
            <Segmented
              label="Type"
              hideLabel
              options={[
                { value: 'standard', label: 'Standard' },
                { value: 'bullet', label: 'Bullet' },
              ]}
              value={shown.bullet ? 'bullet' : 'standard'}
              onChange={setKind}
            />
          </div>
          {!shown.bullet && (
            <p className="text-text-2">
              A bullet is faster but seats only 6, and runs on one of your carriages.
            </p>
          )}
          {!shown.bullet && (
            <div className="flex items-center gap-2">
              <span className="flex-1">Carriages</span>
              {/* aria-disabled, not disabled: focus stays put when the last carriage comes off */}
              <IconButton
                label="Take a carriage off"
                size="sm"
                aria-disabled={shown.cars === 0}
                onClick={detach}
              >
                −
              </IconButton>
              <span
                className="w-4 text-center font-medium tabular-nums"
                aria-label={`${shown.cars} carriages`}
              >
                {shown.cars}
              </span>
              <IconButton label="Add a carriage" size="sm" aria-disabled={free === 0} onClick={attach}>
                +
              </IconButton>
            </div>
          )}
          {shown.others.length > 0 && (
            <div className="grid gap-1.5">
              <span>Move to</span>
              <div className="flex flex-wrap gap-1">
                {shown.others.map((o) => (
                  <Button
                    key={o.id}
                    variant="secondary"
                    size="sm"
                    className="px-2 aria-pressed:border-text-1"
                    aria-label={`Move to Line ${o.slot + 1}, ${LINE_NAMES[o.slot]}`}
                    aria-pressed={shown.moving === o.slot}
                    onClick={() => moveTo(o.id)}
                  >
                    <LineSwatch slot={o.slot} length={SWATCH / 2} className="h-2.5 w-5" />
                    {o.slot + 1}
                  </Button>
                ))}
              </div>
            </div>
          )}
          <p role="status" className={cx('empty:hidden', refused ? 'text-danger' : 'text-text-2')}>
            {refused ?? (shown.moving != null ? `Changes to Line ${shown.moving + 1} at its next stop` : '')}
          </p>
          <Button size="sm" disabled={shown.leaving} onClick={toDepot}>
            Back to depot
          </Button>
        </>
      )}
    </div>
  );
}
