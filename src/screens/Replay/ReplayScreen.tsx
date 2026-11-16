// The replay viewer (REPLAY-004, design spec §9, product spec F2). The game controller plays the stored run in replay
// mode: the log gives each tick's commands, and the map takes only pan and zoom. While it plays, a background pass
// runs the whole replay in slices, so every part of the timeline has its keyframe and a seek anywhere is instant,
// and checks the run ends on its recorded hash. A replay from another build, or one that doesn't end on its hash,
// is marked: it may play out differently from the game it came from (tech spec §12). That pass also gathers the
// timeline's markers; a click on one goes there and outlines what it's about. The Breakdown chip, and Watch replay on
// game over (route `chapter: 'breakdown'`), go to the last 2 minutes with the failing station outlined (REPLAY-005).
import { useEffect, useRef, useState } from 'react';
import { GameContext, useHud } from '@/app/GameContext';
import { reducedMotion, useNav } from '@/app/nav';
import { useShortcuts } from '@/app/shortcuts';
import { createGame, type Game, type Speed } from '@/engine/game';
import { exposeGame } from '@/engine/test-hook';
import { cityOf, type ReplayFile } from '@/features/replay/format';
import { BREAKDOWN_TICKS, type Marker, type MarkerKind, shown } from '@/features/replay/markers';
import { Seeker } from '@/features/replay/seek';
import { attachInput } from '@/input/attach';
import { replays, type StoredReplay } from '@/persist/replays';
import { get as getSettings, lineAids, subscribe, useSettings } from '@/persist/settings';
import { bboxOf, type Box, Camera, inset } from '@/render/camera';
import { qualityFor } from '@/render/quality';
import { createRenderer, type GameRenderer, type View } from '@/render/renderer';
import { readTokens, refreshTokens } from '@/render/theme';
import { TICKS_PER_DAY, TICKS_PER_WEEK } from '@/sim/clock';
import { hashWorld } from '@/sim/hash';
import { Badge } from '@/ui/Badge';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Switch } from '@/ui/Switch';
import { GameCanvas } from '../Game/GameCanvas';
import { Island } from '../Game/HUD/Islands';
import { PulseToggle } from '../Game/HUD/TopBar';
import { PulsePanel, usePulseSwitches } from '../Game/PulsePanel';
import { ShortcutSheet } from '../Game/ShortcutSheet';
import { BreakdownPanel } from './BreakdownPanel';
import { MarkGlyph, MARKS, SPEEDS, Timeline } from './Timeline';

declare const __APP_VERSION__: string;

const FIT_PAD = 40;
const ZOOM_STEP = 1.25;
/** Ticks the background pass runs per slice: about 10 ms. */
const SLICE = 1000;
/** How often the timeline catches up with the playing world, ms. */
const TICK_MS = 100;
const box: Box = { x0: 0, y0: 0, x1: 0, y1: 0 };
const when = (ms: number) =>
  new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** The replay named by the route (`id`, its key in the store), or what to say when it's gone. */
export default function ReplayScreen() {
  const { route, back } = useNav();
  const id = route.params?.id;
  const [stored, setStored] = useState<StoredReplay | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void replays.get(id ?? -1).then((s) => live && setStored(s ?? null));
    return () => void (live = false);
  }, [id]);
  if (stored === undefined) return null;
  if (stored === null)
    return (
      <div className="grid h-full content-start justify-items-center p-6 pt-[15vh]">
        <Card className="w-full max-w-md justify-items-center gap-4 py-10 text-center">
          <h1 className="font-display text-xl font-bold">This replay isn't here any more</h1>
          <p className="text-sm text-text-2">It may have been deleted, or made room for newer ones.</p>
          <Button variant="primary" autoFocus onClick={back}>
            Back
          </Button>
        </Card>
      </div>
    );
  return <Viewer replay={stored.replay} />;
}

function Viewer({ replay }: { replay: ReplayFile }) {
  const nav = useNav();
  const { route } = nav;
  // From game over, the page before is a run that's over: going back to it would start a new one.
  const back = route.params?.chapter === 'breakdown' ? () => nav.navigate('menu') : nav.back;
  const [seeker] = useState(() => new Seeker(replay));
  const end = seeker.end;
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = useRef({ w: 1, h: 1, scale: 1 });
  const renderer = useRef<GameRenderer>(null);
  const camera = useRef<Camera>(null);
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [view, setView] = useState<View | null>(null); // the renderer's, for the Pulse panel
  const [tick, setTick] = useState(0);
  const [follow, setFollow] = useState(true);
  const [differs, setDiffers] = useState(replay.appVersion !== __APP_VERSION__);
  const [done, setDone] = useState(false); // the background pass has reached the end: every marker is in
  const [chapter, setChapter] = useState(false); // the Breakdown panel
  const [help, setHelp] = useState(false);
  const [pulse, setPulse] = usePulseSwitches();
  const quality = useSettings((s) => qualityFor(s.quality));

  useEffect(() => {
    const city = cityOf(replay);
    const cam = new Camera(city.bounds);
    const motion = () => (reducedMotion() ? 'reduced' : 'full');
    const r = createRenderer(canvas.current!, { camera: cam, theme: readTokens(), motion: motion() });
    r.resize(size.current.w, size.current.h, size.current.scale);
    const restyle = () => {
      refreshTokens();
      r.setTheme(readTokens(), motion());
    };
    const attrs = new MutationObserver(restyle);
    attrs.observe(document.documentElement, { attributeFilter: ['data-theme', 'data-motion'] });
    const aids = () => Object.assign(r.view, lineAids());
    aids();
    const unaids = subscribe(aids);
    camera.current = cam;
    renderer.current = r;
    const g = createGame({
      cityId: replay.cityId,
      city,
      rules: replay.rules,
      seed: replay.seed,
      script: seeker.script,
      autoPause: () => true,
      minFrameMs: () => qualityFor(getSettings().quality).minFrameMs,
      renderer: {
        draw(world, alpha, dt, events) {
          cam.update(dt, bboxOf(world.stations, box));
          r.draw(world, alpha, dt, events);
        },
      },
    });
    g.setSpeed(4);
    if (route.params?.chapter === 'breakdown' && replay.summary.cause !== null) breakdown(g, r.view); // not an ended Endless run
    const detach = attachInput(canvas.current!, { camera: cam, hitTest: () => null, tools: [] });
    // The map stays clear of the bars above and below it.
    const ro = new ResizeObserver(() => {
      const insets = {
        top: top.current!.getBoundingClientRect().bottom,
        right: 0,
        bottom: innerHeight - bottom.current!.getBoundingClientRect().top,
        left: 0,
      };
      cam.pad = inset(FIT_PAD, insets);
      r.view.insets = insets;
    });
    ro.observe(top.current!);
    ro.observe(bottom.current!);
    const following = setInterval(() => setTick(g.world.tick), TICK_MS);
    // The background pass: a slice at a time, so the replay plays on meanwhile.
    let pass = 0;
    let slice: ReturnType<typeof setTimeout>;
    const more = () => {
      pass = Math.min(end, pass + SLICE);
      const w = seeker.seek(pass);
      if (pass < end) return void (slice = setTimeout(more));
      if (w.tick !== end || hashWorld(w) !== replay.finalHash) setDiffers(true);
      setDone(true);
    };
    slice = setTimeout(more);
    const unhook = exposeGame(g, cam, r.view);
    setGame(g);
    setView(r.view);
    return () => {
      clearTimeout(slice);
      clearInterval(following);
      ro.disconnect();
      unhook();
      detach();
      g.dispose();
      attrs.disconnect();
      unaids();
      r.dispose();
      camera.current = renderer.current = null;
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- one replay per mount: ReplayScreen keys it
  }, []);
  useEffect(() => renderer.current?.setQuality(quality), [quality]);

  useEffect(() => {
    if (camera.current) camera.current.autoFit = follow;
  }, [follow]);

  /** Outline a station, or bring a line to the front; or neither. */
  function outline(v: View, station?: number, line?: number) {
    v.selected = station ?? null;
    v.line = line ?? null;
  }
  /** The last 2 minutes, from their start, with the failing station outlined and the panel open. */
  function breakdown(g: Game, v: View) {
    g.setWorld(seeker.seek(end - BREAKDOWN_TICKS));
    setTick(g.world.tick);
    outline(v, replay.summary.cause ?? undefined);
    setChapter(true);
    g.resume();
  }
  const seek = (t: number) => {
    if (!game) return;
    game.setWorld(seeker.seek(t));
    setTick(game.world.tick);
    if (view) outline(view);
  };
  const goTo = (m: Marker) => {
    seek(m.tick);
    if (view) outline(view, m.station, m.line);
  };
  const play = () => {
    if (!game) return;
    if (!game.paused && game.world.tick < end) return game.pause();
    if (game.world.tick >= end) seek(0); // from the top again
    game.resume();
  };
  const faster = (d: 1 | -1) => {
    if (!game) return;
    const i = SPEEDS.indexOf(game.speed as (typeof SPEEDS)[number]);
    game.setSpeed(SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, i + d))]!);
  };
  const zoom = (factor: number) => camera.current?.zoomAt(camera.current.w / 2, camera.current.h / 2, factor);
  const city = cityOf(replay);
  useShortcuts({
    replayPlay: play,
    replayDay: (e) => seek(tick + (e.key === 'ArrowLeft' ? -TICKS_PER_DAY : TICKS_PER_DAY)),
    replayWeek: (e) => seek(tick + (e.key === 'ArrowLeft' ? -TICKS_PER_WEEK : TICKS_PER_WEEK)),
    replayEnds: (e) => seek(e.key === 'Home' ? 0 : end),
    slower: () => faster(-1),
    faster: () => faster(1),
    pulse: () => setPulse({ on: !pulse.on }),
    zoomIn: () => zoom(ZOOM_STEP),
    zoomOut: () => zoom(1 / ZOOM_STEP),
    fit: () => camera.current?.fit({ x0: 0, y0: 0, x1: city.bounds.w, y1: city.bounds.h }),
    help: () => setHelp(true),
  });

  return (
    <div className="relative h-full">
      <GameCanvas
        qualityCap={quality.cap}
        onReady={(c) => (canvas.current = c)}
        onResize={(w, h, scale) => {
          size.current = { w, h, scale };
          renderer.current?.resize(w, h, scale);
        }}
      />
      <div className="pointer-events-none absolute inset-0 flex flex-col gap-2 p-safe">
        <div ref={top} className="flex flex-wrap items-start gap-2 px-2 pt-2 md:px-4 md:pt-4">
          <Island className="flex min-w-0 items-center gap-2 py-1.5 pl-1.5">
            <Button variant="ghost" size="sm" onClick={back}>
              Back
            </Button>
            <div className="grid min-w-0">
              <h1 className="truncate font-display text-lg font-bold">
                Replay · {city.name} · {replay.summary.score.toLocaleString()} delivered
              </h1>
              <p className="flex flex-wrap items-center gap-2 text-sm text-text-2">
                {when(replay.createdAt)}
                {differs && (
                  <Badge
                    tone="warning"
                    title="Recorded by another version of the game, or it plays out differently."
                  >
                    May not match the game
                  </Badge>
                )}
              </p>
            </div>
          </Island>
          <div className="ml-auto flex items-start gap-2">
            <Island className="flex min-h-10 items-center">
              <Switch label="Follow growth" checked={follow} onChange={setFollow} />
            </Island>
            {game && <PulseToggle on={pulse.on} onToggle={() => setPulse({ on: !pulse.on })} />}
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col items-end justify-end px-2 md:justify-start md:px-4">
          {game && view && (
            <GameContext value={game}>
              <PulsePanel
                switches={pulse}
                set={setPulse}
                view={view}
                onShow={(p) => camera.current?.centreOn(p)}
                className="max-h-[40dvh] min-h-0 w-full md:max-h-full md:w-72"
              />
            </GameContext>
          )}
        </div>
        <div ref={bottom} className="grid justify-items-start gap-2 px-2 pb-2 md:px-4 md:pb-4">
          {chapter && done && (
            <BreakdownPanel
              markers={seeker.marks.markers}
              queue={seeker.marks.queue}
              tick={tick}
              onClose={() => setChapter(false)}
            />
          )}
          <Island className="pointer-events-auto grid w-full gap-1">
            {done && (
              <div className="flex items-center gap-4">
                <ul
                  aria-label="Marker key"
                  className="flex flex-wrap gap-x-3 text-xs text-text-2 max-sm:hidden"
                >
                  {(Object.keys(MARKS) as MarkerKind[]).map((k) => (
                    <li key={k} className="flex items-center gap-1">
                      <span className={MARKS[k].className}>
                        <MarkGlyph kind={k} />
                      </span>
                      {MARKS[k].name}
                    </li>
                  ))}
                </ul>
                {replay.summary.cause !== null && !chapter && game && view && (
                  <Button size="sm" className="ml-auto" onClick={() => breakdown(game, view)}>
                    Breakdown
                  </Button>
                )}
              </div>
            )}
            {game && (
              <GameContext value={game}>
                <Transport
                  tick={tick}
                  end={end}
                  onSeek={seek}
                  onPlay={play}
                  game={game}
                  markers={done ? shown(seeker.marks.markers) : []}
                  onMarker={goTo}
                />
              </GameContext>
            )}
          </Island>
        </div>
      </div>
      <ShortcutSheet open={help} onClose={() => setHelp(false)} />
    </div>
  );
}

/** The timeline, reading play and speed from the game's HUD store. */
function Transport(props: {
  tick: number;
  end: number;
  game: Game;
  onSeek: (t: number) => void;
  onPlay: () => void;
  markers: readonly Marker[];
  onMarker: (m: Marker) => void;
}) {
  const { game } = props;
  const paused = useHud((s) => s.paused);
  const speed = useHud((s) => s.speed);
  return (
    <Timeline
      {...props}
      playing={!paused && props.tick < props.end}
      speed={speed}
      onSpeed={(s: Speed) => game.setSpeed(s)}
    />
  );
}
