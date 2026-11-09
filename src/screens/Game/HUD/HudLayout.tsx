// The HUD frame (UI-007, UI-019; design spec §9 B and §10): islands floating over the full-bleed map, kept inside the
// safe areas. Only the islands take pointer events: everywhere else, presses fall through to the map.
//   wide       inset 16 px (24 px from 1280 px). The top row is a 1fr/auto/1fr grid, so the score stays centred and
//              the corners never run into it. The bottom row has the line strip left and the dock right.
//   landscape  phones on their side: one row along the top, and the strip and dock behind a pill in each corner.
//   portrait   one bar along the bottom with the tabs Lines, Stock and Speed, and the open one's panel above them.
// On phones one panel is open at most. The Pulse button follows the speed control top right (portrait has it alone
// there), and its panel hangs under it, or tops the bottom bar in portrait (PULSE-005). `onInsets` hears how far the
// two rows and an open Pulse panel reach in from each side, whenever that changes: the camera fits the map inside
// them (GameScreen), and the edge indicators stay there (CANVAS-009).
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Insets } from '@/render/camera';
import { cx } from '@/ui/cx';
import { Island } from './Islands';
import { type Panel, PanelToggle } from './PanelToggle';

/** 'wide' is desktop, laptop and tablet; the other two are phones, or windows as small as one. */
type Layout = 'wide' | 'landscape' | 'portrait';

// Where a phone starts; `data-layout` on the HUD carries the result to the styles. Most phones are wider than 768 px on their side, so a short view counts as a phone too (D-92).
const PORTRAIT = '(orientation: portrait) and (max-width: 767.98px)';
const LANDSCAPE =
  '(orientation: landscape) and (max-width: 767.98px), (orientation: landscape) and (max-height: 499.98px)';

const queries = () => [matchMedia(PORTRAIT), matchMedia(LANDSCAPE)] as const;

function subscribe(fn: () => void) {
  const qs = queries();
  for (const q of qs) q.addEventListener('change', fn);
  return () => {
    for (const q of qs) q.removeEventListener('change', fn);
  };
}

const now = (): Layout => {
  const [portrait, landscape] = queries();
  return portrait.matches ? 'portrait' : landscape.matches ? 'landscape' : 'wide';
};

const useLayout = (): Layout => useSyncExternalStore(subscribe, now);

/** A panel's contents, and whether it is closed. It stays mounted, so its shortcuts and dialogs keep working. */
type PanelSlot = (hidden: boolean) => ReactNode;
interface Regions {
  topLeft: ReactNode;
  score: ReactNode;
  alert: ReactNode;
  /** Shown over the map under the top row; it doesn't count towards the insets, so it never moves the camera. */
  toast: ReactNode;
  /** Under the top row on the right, out of the insets like the toast: one-time hints. */
  hint: ReactNode;
  pulseToggle: ReactNode;
  /** Pulse is showing. Opening it on a phone held upright closes the open panel, as the tabs do each other. */
  pulseOn: boolean;
  /** The Pulse panel, given the classes that size it here. It hides itself while Pulse is off. */
  pulse: (className: string) => ReactNode;
  speed: PanelSlot;
  /** The speed tab's name on phones, when its panel holds more than the speed (Zen). */
  speedLabel?: string;
  lines: PanelSlot;
  stock: PanelSlot;
  onInsets: (insets: Insets) => void;
}

export function HudLayout(props: Regions) {
  const {
    topLeft,
    score,
    alert,
    toast,
    hint,
    pulseToggle,
    pulseOn,
    pulse,
    speed,
    speedLabel,
    lines,
    stock,
    onInsets,
  } = props;
  const layout = useLayout();
  const wide = layout === 'wide';
  const portrait = layout === 'portrait';
  const landscape = layout === 'landscape';
  // Until the player picks one, portrait shows the lines and landscape shows the map.
  const [picked, setPicked] = useState<Panel | null>();
  const [pulseWas, setPulseWas] = useState(pulseOn);
  if (pulseOn !== pulseWas) {
    setPulseWas(pulseOn);
    if (pulseOn && portrait) setPicked(null);
  }
  const open = picked === undefined ? (portrait ? 'lines' : null) : picked;
  const hidden = (p: Panel) => !wide && open !== p;
  const toggle = (panel: Panel, className?: string) => (
    <PanelToggle
      panel={panel}
      open={open === panel}
      onToggle={(p) => setPicked(open === p ? null : p)}
      {...(panel === 'speed' && speedLabel && { label: speedLabel })}
      className={className ?? ''}
    />
  );

  const hudRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const pulseRef = useRef<HTMLDivElement>(null); // no width while the panel is hidden or in the bottom bar
  const report = useRef(onInsets);
  useEffect(() => {
    report.current = onInsets;
  });
  useEffect(() => {
    const [hud, top, bottom, side] = [
      hudRef.current!,
      topRef.current!,
      bottomRef.current!,
      pulseRef.current!,
    ];
    // Rows and the panel only grow and shrink, and the frame resizes with the view, so watching them sees every move.
    const ro = new ResizeObserver(() => {
      const f = hud.getBoundingClientRect();
      const t = top.getBoundingClientRect();
      const p = side.getBoundingClientRect();
      report.current({
        top: t.bottom - f.top,
        right: Math.max(f.right - t.right, p.width && f.right - p.left),
        bottom: f.bottom - bottom.getBoundingClientRect().top,
        left: t.left - f.left,
      });
    });
    for (const el of [hud, top, bottom, side]) ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div
      ref={hudRef}
      data-hud
      data-layout={layout}
      className="group/hud pointer-events-none absolute inset-0 flex p-safe"
    >
      <div className={cx('flex min-w-0 flex-1 flex-col justify-between', wide ? 'm-4 xl:m-6' : 'm-2')}>
        <div className="relative">
          <div
            ref={topRef}
            className={
              wide
                ? 'grid grid-cols-[1fr_auto_1fr] items-start gap-2'
                : 'flex flex-wrap items-center justify-between gap-2'
            }
          >
            <div className="flex items-start gap-2">{topLeft}</div>
            <div className={wide ? 'grid justify-items-center gap-2' : landscape ? 'flex gap-2' : 'contents'}>
              {score}
              <div className={cx('empty:hidden', portrait && 'flex grow justify-center')}>{alert}</div>
            </div>
            {/* ml-auto: wrapped onto a second row in portrait, it stays on the right */}
            <div className="ml-auto flex items-start justify-end gap-2">
              {!portrait && speed(false)}
              {pulseToggle}
            </div>
          </div>
          <div data-toast className="absolute inset-x-0 top-full mt-2 flex justify-center">
            {toast}
          </div>
          <div className="absolute top-full right-0 mt-2">{hint}</div>
        </div>
        {/* The room between the rows: the Pulse panel hangs at its right, as tall as its content or the room */}
        <div className="flex min-h-0 flex-1 flex-col items-end py-2">
          <div ref={pulseRef} className="flex min-h-0 flex-col">
            {!portrait && pulse(wide ? 'min-h-0 w-72' : 'min-h-0 w-64')}
          </div>
        </div>
        <div
          ref={bottomRef}
          className={
            portrait
              ? // one bar: the panel and the tabs are islands that touch
                'flex flex-col overflow-hidden rounded-lg shadow-e1 [&>[data-island]]:rounded-none [&>[data-island]]:shadow-none'
              : 'flex items-end gap-2'
          }
        >
          {portrait && pulse('max-h-[40dvh]')}
          {landscape && <Island dense>{toggle('lines')}</Island>}
          {lines(hidden('lines'))}
          {!portrait && <span className="flex-1" />}
          {stock(hidden('stock'))}
          {landscape && <Island dense>{toggle('stock')}</Island>}
          {portrait && speed(hidden('speed'))}
          {portrait && (
            <Island dense className="grid grid-cols-3 gap-1">
              {toggle('lines', 'w-full')}
              {toggle('stock', 'w-full')}
              {toggle('speed', 'w-full')}
            </Island>
          )}
        </div>
      </div>
    </div>
  );
}
