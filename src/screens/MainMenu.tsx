// The main menu (UI-012, design spec §9A). Behind it the real engine plays the attract demo (content/demo.ts),
// dimmed and out of reach of input. In front: the logo, the menu and the way to Settings and Stats. Items a build
// doesn't have yet (Modes, Achievements) aren't shown at all. Daily Dispatch carries a dot until today's challenge
// has been played (DAILY-003). Up and down arrows move through the items.
import { type RefObject, useEffect, useRef, useState } from 'react';
import { reducedMotion, useNav } from '@/app/nav';
import { newVersionReady } from '@/app/offline';
import { useShortcuts } from '@/app/shortcuts';
import { CITIES } from '@/content/cities';
import { DEMO } from '@/content/demo';
import { createGame, type Game } from '@/engine/game';
import { dayKey } from '@/features/daily/seed';
import { getRecord } from '@/persist/challenges';
import { saves, type SaveFile } from '@/persist/saves';
import { get as getSettings, useSettings } from '@/persist/settings';
import { bboxOf, type Box, Camera, inset } from '@/render/camera';
import { qualityFor } from '@/render/quality';
import { createRenderer, type GameRenderer } from '@/render/renderer';
import { readTokens, refreshTokens } from '@/render/theme';
import { clockOf } from '@/sim/clock';
import { Button } from '@/ui/Button';
import { cx } from '@/ui/cx';
import { Logo } from '@/ui/Logo';
import { GameCanvas } from './Game/GameCanvas';
import { ShortcutSheet } from './Game/ShortcutSheet';
import { Settings } from './Settings';

/** CSS px kept clear around the demo network when the camera fits it, past the title and the menu. */
const FIT_PAD = 80;
/** The entrance (logo drawing, items staggering in) plays on the first visit of a page load only. */
let entered = false;

/**
 * The demo, played from DEMO.from and back there at DEMO.end, at 1×. Commands are applied at the frame that
 * reaches their tick. Under reduced motion it is one still frame, the demo paused at DEMO.from. A theme or motion
 * change made from the menu's Settings shows at once, as on the game screen (A11Y-005). The network keeps clear of
 * the title and of the menu, a column on the left from md up and a block at the foot on a phone (UI-023).
 */
function Attract({
  header,
  menu,
}: {
  header: RefObject<HTMLElement | null>;
  menu: RefObject<HTMLElement | null>;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = useRef({ w: 1, h: 1, scale: 1 });
  const renderer = useRef<GameRenderer>(null);
  const quality = useSettings((s) => qualityFor(s.quality));
  useEffect(() => {
    const city = CITIES[DEMO.cityId]!;
    const cam = new Camera(city.bounds);
    // Framed afresh whenever the layout moves: auto-fit only zooms out and pans the least way, so a fit made against
    // an earlier layout would stick. From the opening pose it lands the same however the layout got there.
    const frame = () => {
      const c = canvas.current!.getBoundingClientRect();
      const t = header.current!.getBoundingClientRect();
      const m = menu.current!.getBoundingClientRect();
      const column = m.width < c.width / 2;
      cam.pad = inset(FIT_PAD, {
        top: t.bottom - c.top,
        left: column ? m.right - c.left : 0,
        bottom: column ? 0 : c.bottom - m.top,
        right: 0,
      });
      Object.assign(cam, { x: city.bounds.w / 2, y: city.bounds.h / 2, zoom: 1 });
    };
    frame(); // refs are set before effects run, so the first frame is framed too
    const ro = new ResizeObserver(frame);
    for (const el of [canvas.current!, header.current!, menu.current!]) ro.observe(el);
    const r = createRenderer(canvas.current!, {
      camera: cam,
      theme: readTokens(),
      motion: reducedMotion() ? 'reduced' : 'full',
    });
    r.resize(size.current.w, size.current.h, size.current.scale);
    renderer.current = r;
    const box: Box = { x0: 0, y0: 0, x1: 0, y1: 0 };
    const { commands } = DEMO;
    let g: Game;
    let next = 0;
    const due = () => {
      while (next < commands.length && commands[next]!.tick <= g.world.tick) g.queue(commands[next++]!.cmd);
    };
    const start = () => {
      next = 0;
      g = createGame({
        cityId: DEMO.cityId,
        rules: DEMO.rules,
        seed: DEMO.seed,
        autoPause: () => false, // nobody would resume it
        minFrameMs: () => qualityFor(getSettings().quality).minFrameMs,
        renderer: {
          draw(world, alpha, dt, events) {
            if (world.tick >= DEMO.end) {
              g.dispose();
              start();
              return;
            }
            due();
            cam.update(dt, bboxOf(world.stations, box));
            r.draw(world, alpha, dt, events);
          },
        },
      });
      // Fast-forward to the start, applying each command at its tick (a few ms of simulation).
      while (g.world.tick < DEMO.from) {
        due();
        const at = g.world.tick;
        g.stepTicks(Math.min(DEMO.from, commands[next]?.tick ?? DEMO.from) - at || 1);
        if (g.world.tick === at) break; // stuck on an upgrade no command picks: demo.test.ts guards this
      }
      due();
      if (reducedMotion()) g.pause();
    };
    start();
    const restyle = () => {
      refreshTokens();
      const still = reducedMotion();
      r.setTheme(readTokens(), still ? 'reduced' : 'full');
      if (still) g.pause();
      else g.resume();
    };
    const attrs = new MutationObserver(restyle);
    attrs.observe(document.documentElement, { attributeFilter: ['data-theme', 'data-motion'] });
    const osMotion = matchMedia('(prefers-reduced-motion: reduce)');
    osMotion.addEventListener('change', restyle);
    return () => {
      ro.disconnect();
      attrs.disconnect();
      osMotion.removeEventListener('change', restyle);
      g.dispose();
      r.dispose();
      renderer.current = null;
    };
  }, [header, menu]); // refs: stable, so it runs once
  useEffect(() => renderer.current?.setQuality(quality), [quality]);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 opacity-60">
      <GameCanvas
        qualityCap={quality.cap}
        onReady={(c) => (canvas.current = c)}
        onResize={(w, h, scale) => {
          size.current = { w, h, scale };
          renderer.current?.resize(w, h, scale);
        }}
      />
    </div>
  );
}

export function MainMenu() {
  const { navigate } = useNav();
  const [entrance] = useState(() => !entered);
  const [save, setSave] = useState<SaveFile | 'old' | null>(null); // the Continue slot (PERSIST-003)
  const [notice, setNotice] = useState<string | null>(null); // from storage (persist/idb.ts), e.g. it fell back
  const [help, setHelp] = useState(false); // the shortcut sheet
  const [settings, setSettings] = useState(false);
  const [dailyDone, setDailyDone] = useState(true); // no dot until the records say otherwise
  const [update, setUpdate] = useState(false); // a newer build is out (RELEASE-005): offered here, never in a game
  const main = useRef<HTMLElement>(null);
  const more = useRef<HTMLElement>(null);
  const top = useRef<HTMLElement>(null);
  useEffect(() => {
    entered = true;
    let live = true;
    // Listening first: the menu's save check is often the first storage call, the one that finds out it can't save.
    const onNotice = (e: Event) => setNotice((e as CustomEvent<string>).detail);
    addEventListener('hw:toast', onNotice);
    void saves.load().then((s) => live && setSave(s));
    void getRecord(dayKey(new Date())).then((r) => live && setDailyDone(!!r));
    void newVersionReady().then((v) => live && setUpdate(v));
    return () => {
      live = false;
      removeEventListener('hw:toast', onNotice);
    };
  }, []);

  const move = (d: 1 | -1) => {
    const items = [main, more].flatMap((n) => [...(n.current?.querySelectorAll('button') ?? [])]);
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    items[i < 0 ? (d > 0 ? 0 : items.length - 1) : (i + d + items.length) % items.length]?.focus();
  };
  useShortcuts({ moveInMenu: (e) => move(e.key === 'ArrowDown' ? 1 : -1), help: () => setHelp(true) });

  const items = [
    save &&
      save !== 'old' && {
        label: 'Continue',
        detail: `${(CITIES[save.world.cityId] ?? save.world.city).name}, week ${clockOf(save.world.tick).week}, ${save.world.stats.delivered.toLocaleString()} delivered`,
        go: () => navigate('game', { save: 'continue' }), // PERSIST-003 restores from it
      },
    { label: 'New game', go: () => navigate('citySelect') },
    { label: 'Daily Dispatch', go: () => navigate('daily'), dot: !dailyDone },
    { label: 'Replays', go: () => navigate('replay') },
    { label: 'Map editor', go: () => navigate('editor') },
  ].filter((x) => !!x);
  const stagger = (i: number) =>
    entrance && !reducedMotion()
      ? {
          className: 'animate-[fade-in_var(--dur-base)_var(--ease-enter)_both]',
          delay: `calc(var(--dur-stagger) * ${i})`,
        }
      : null;

  return (
    <div className="relative h-full overflow-hidden">
      <Attract header={top} menu={main} />
      <div className="relative h-full p-safe">
        <div className="grid h-full grid-rows-[auto_1fr_auto] gap-8 p-6 md:p-12">
          <header ref={top} className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-3xl md:text-display">
                <Logo entrance={entrance} />
              </h1>
              <p className="mt-1 text-lg text-text-2">A metro-building puzzle.</p>
            </div>
            <nav ref={more} aria-label="Settings, stats and achievements" className="flex flex-wrap gap-1">
              <Button variant="ghost" onClick={() => setSettings(true)}>
                Settings
              </Button>
              <Button variant="ghost" onClick={() => navigate('stats')}>
                Stats
              </Button>
              <Button variant="ghost" onClick={() => navigate('achievements')}>
                Achievements
              </Button>
            </nav>
          </header>
          <nav
            ref={main}
            aria-label="Main menu"
            className="grid w-full gap-2 self-end md:max-w-xs md:self-center"
          >
            {save === 'old' && (
              <p className="flex items-center justify-between gap-3 text-sm text-text-2">
                This save is from an older version.
                <Button size="sm" onClick={() => void saves.discard().then(() => setSave(null))}>
                  Discard
                </Button>
              </p>
            )}
            {items.map((item, i) => {
              const s = stagger(i);
              return (
                <Button
                  key={item.label}
                  variant={i === 0 ? 'primary' : 'secondary'}
                  size="lg"
                  onClick={item.go}
                  aria-label={
                    'detail' in item
                      ? `${item.label}, ${item.detail}`
                      : 'dot' in item && item.dot
                        ? `${item.label}, not played today`
                        : undefined
                  }
                  // The detail (Continue's city, week and score) gets its own line: it's longer than the button.
                  className={cx('justify-start', 'detail' in item && 'h-auto! min-h-13 py-2', s?.className)}
                  style={s ? { animationDelay: s.delay } : undefined}
                >
                  {'detail' in item ? (
                    // The space keeps "Continue" and the city apart in the text its name is matched to (WCAG 2.5.3)
                    <span className="grid justify-items-start text-left">
                      {item.label}{' '}
                      <span className="text-sm font-normal whitespace-normal">{item.detail}</span>
                    </span>
                  ) : 'dot' in item && item.dot ? (
                    <>
                      {item.label}
                      <span aria-hidden className="size-2 rounded-full bg-accent" />
                    </>
                  ) : (
                    item.label
                  )}
                </Button>
              );
            })}
          </nav>
          <div className="flex items-end justify-between gap-4">
            <p role="status" className="text-sm text-text-2 empty:hidden">
              {notice}
            </p>
            {update && (
              <p role="status" className="flex items-center gap-3 text-sm text-text-2">
                New version ready
                <Button size="sm" onClick={() => location.reload()}>
                  Reload
                </Button>
              </p>
            )}
            {/* Touch screens have no keys to list; `?` still works with a keyboard attached */}
            <Button
              variant="ghost"
              size="sm"
              kbd="?"
              className="ml-auto pointer-coarse:hidden"
              onClick={() => setHelp(true)}
            >
              Shortcuts
            </Button>
          </div>
        </div>
      </div>
      <ShortcutSheet open={help} onClose={() => setHelp(false)} />
      <Settings open={settings} onClose={() => setSettings(false)} />
    </div>
  );
}
