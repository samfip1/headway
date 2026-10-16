// The game screen (UI-007): the full-bleed canvas, the game controller, the camera, input and the renderer, with
// the HUD islands over them. The game is created when the screen mounts and disposed when it unmounts. React holds
// only the reference, set once (the HUD's GameContext needs it during render); nothing in the world ever enters
// React state, and the HUD reads its snapshot with useHud.
import { Profiler, useEffect, useId, useRef, useState } from 'react';
import { GameContext } from '@/app/GameContext';
import { type Params, reducedMotion, useNav } from '@/app/nav';
import { useShortcuts } from '@/app/shortcuts';
import { useHotkeys } from '@/app/useHotkeys';
import { CROWD_WARN_LEVELS } from '@/content/balance';
import { CITIES } from '@/content/cities';
import { ambience, consume, play } from '@/audio/engine';
import { createGame, type Game } from '@/engine/game';
import { createPerfOverlay, type PerfOverlay } from '@/engine/perf-overlay';
import { exposeGame, HOOK } from '@/engine/test-hook';
import { post, SERVER } from '@/features/daily/leaderboard';
import { replayOf, type ReplayFile } from '@/features/replay/format';
import { encodeShare, shareUrl, type SharedMap, toPlay } from '@/features/share/link';
import { maps } from '@/persist/maps';
import { type GameRecord, recordGame } from '@/persist/records';
import { replays } from '@/persist/replays';
import { saves, type SaveFile, type RunChallenge } from '@/persist/saves';
import { lineAids, get as settings, subscribe, useSettings } from '@/persist/settings';
import { attachInput, type Tool } from '@/input/attach';
import { drawLineTool } from '@/input/tools/draw-line';
import { dropTool, type Ghost } from '@/input/tools/drop';
import { NO_ROOM, type ZenTool, zenStationTool } from '@/input/tools/zen-station';
import { editLineTool } from '@/input/tools/edit-line';
import { keyboardRouteTool } from '@/input/tools/keyboard-route';
import { announce, Announcer, echo } from '@/ui/Announcer';
import { addHitLayer, chevronHits, HIT_PX_COARSE, type Hit, hitTest } from '@/input/hit';
import { bboxOf, type Box, Camera, inset } from '@/render/camera';
import { AUTO_START, createAuto, qualityFor } from '@/render/quality';
import { createRenderer, type GameRenderer, type Motion } from '@/render/renderer';
import { readTokens, refreshTokens } from '@/render/theme';
import { challengeFor } from '@/features/daily/generate';
import { challengeLink } from '@/features/share/result';
import { allRecords, recordAttempt, streak } from '@/persist/challenges';
import { tracker } from '@/features/achievements';
import { dateOf } from '@/features/daily/seed';
import { customRules, MODES, type ModeId, rulesFor } from '@/sim/modes';
import { dirty, parked } from '@/features/editor/state';
import type { CityConfig, Command, Id, ModeRules, RejectReason, Vec, World } from '@/sim/types';
import { Button } from '@/ui/Button';
import { cssMs, cx } from '@/ui/cx';
import { toast, Toasts } from '@/ui/Toast';
import { GameOver } from '../GameOver';
import { ZenPanel } from './ZenPanel';
import { GameCanvas } from './GameCanvas';
import { PauseMenu } from './PauseMenu';
import { PulseHint, PulsePanel, usePulseSwitches } from './PulsePanel';
import { NetworkSummary } from './NetworkSummary';
import { ShortcutSheet } from './ShortcutSheet';
import { spoken } from './spoken';
import { UpgradeModal } from './UpgradeModal';
import { Dock } from './HUD/Dock';
import { DragGhost } from './HUD/DragGhost';
import { HudLayout } from './HUD/HudLayout';
import { Island } from './HUD/Islands';
import { LineStrip } from './HUD/LineStrip';
import { ObjectiveChip } from './HUD/ObjectiveChip';
import { ScoreCounter } from './HUD/ScoreCounter';
import { TrainPopover } from './HUD/TrainPopover';
import { AlertChip, Clock, PulseToggle, SpeedControl } from './HUD/TopBar';

/** The city City Select or a seed link picked (`{city}`). */
function newCity(params?: Params): CityConfig {
  const id = params?.city;
  return (typeof id === 'string' && CITIES[id]) || CITIES.verrow!;
}
/** CSS px kept clear around a fitted view until the HUD has measured itself. */
const FIT_PAD = 56;
/** How far one press of an arrow key moves the map, CSS px. */
// ponytail: a held key moves by the OS key repeat; pan by the frame while it's down if that feels jerky
const PAN_PX = 80;
const PAN: Record<string, [number, number]> = {
  ArrowLeft: [PAN_PX, 0],
  ArrowRight: [-PAN_PX, 0],
  ArrowUp: [0, PAN_PX],
  ArrowDown: [0, -PAN_PX],
};
/** How much one press of + or − zooms. */
const ZOOM_STEP = 1.25;
const box: Box = { x0: 0, y0: 0, x1: 0, y1: 0 };
const motion = (): Motion => (reducedMotion() ? 'reduced' : 'full');
/** The most crowded station past the danger level, which the camera nudge brings into view (CANVAS-009). */
function urgentStation(w: Readonly<World>): Vec | null {
  let at: Vec | null = null;
  let worst: number = CROWD_WARN_LEVELS[1];
  for (const s of w.stations) if (s.crowd >= worst) [at, worst] = [s.pos, s.crowd];
  return at;
}
/** How often the canvas's text summary is refreshed, ms. */
const SUMMARY_MS = 2000;
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** "Metro map: 12 stations, 4 lines, 2 stations crowding", counting crowding as the alert chip does. */
function mapSummary(w: Readonly<World>): string {
  const crowding = w.stations.filter((s) => s.crowd > 0).length;
  const crowd = crowding ? `, ${count(crowding, 'station')} crowding` : '';
  return `Metro map: ${count(w.stations.length, 'station')}, ${count(w.lines.length, 'line')}${crowd}`;
}
/**
 * The challenge the run is for (`{challenge: 'daily'}`, DAILY-002): today's or this week's, or the one `key` names
 * (a shared link, DAILY-003).
 */
function challengeOf(params?: Params) {
  const kind = params?.challenge;
  if (kind !== 'daily' && kind !== 'weekly') return null;
  const at = typeof params?.key === 'string' ? dateOf(kind, params.key) : new Date();
  return at && challengeFor(kind, at);
}
/** A new run's mode, from City Select (MODE-002); Classic without one. A continued run's comes from its save. */
const modeOf = (params?: Params): ModeId =>
  typeof params?.mode === 'string' && Object.hasOwn(MODES, params.mode) ? (params.mode as ModeId) : 'classic';
/** Dev and test builds can fix the seed with `?seed=7`, so a test can count on the opening stations. */
const seedParam = () => (HOOK && Number(new URLSearchParams(location.search).get('seed'))) || 0;
/** Test builds can open the reference scenario (PERF-002) with `?scenario=stress`: built in the sim, run at 4×. */
const STRESS = HOOK && new URLSearchParams(location.search).get('scenario') === 'stress';
/** Auto quality steps with the frames (PERF-005), but not under automation, where screenshots and timings would
 *  hang on the machine's load, unless a test build asks with `?adapt`. */
const ADAPT = !navigator.webdriver || (HOOK && new URLSearchParams(location.search).has('adapt'));
// HOOK spelled out, as App does for the gallery: Rollup only drops the chunk on a condition it can see is false
const stressRun =
  import.meta.env.DEV || import.meta.env.VITE_TEST_HOOK === '1'
    ? async (): Promise<SaveFile> => {
        const { stressWorld } = await import('@/sim/testing');
        return { v: 1, savedAt: 0, world: stressWorld(), log: [], appVersion: '' };
      }
    : null;

/** The performance overlay (PERF-001): shown with `?perf` in any build; in dev, Shift+P also toggles it. */
const PERF_ASKED = new URLSearchParams(location.search).has('perf');
const PERF = import.meta.env.DEV || PERF_ASKED;

/** Why a step was refused, in the player's words: by the pointer, and read out (A11Y-004). */
const WHY: Partial<Record<RejectReason, string>> = {
  duplicateStop: 'Already on this line',
  noLineSlot: 'All lines in use',
  tooShort: 'A loop needs 3 stops',
  notAllowed: "A loop can't be extended",
  noRoom: NO_ROOM,
  inUse: 'Take its lines off it first',
  noLoco: 'No locomotives left',
  noCar: 'No carriages left',
  noInterchange: 'No interchanges left',
};

/**
 * Continue opens this screen with `{save: 'continue'}`, and so does a reload of a run or Back to one: the saved run
 * goes on (PERSIST-003). Restart (UI-014) remounts the run, so the game, the canvas and every HUD state start fresh.
 */
export function GameScreen() {
  const { route, back } = useNav();
  const [run, setRun] = useState(0);
  // A playtest from the City Creator (CITY-005) plays the parked draft. After a reload there's none: back it goes.
  const [draft] = useState(() =>
    route.params?.playtest === 1 ? (parked.state?.history.present ?? null) : undefined,
  );
  useEffect(() => {
    if (draft === null) back();
  }, [draft, back]);
  // The draft isn't saved anywhere yet, so closing the tab mid-playtest asks first, as the editor does
  useEffect(() => {
    if (!draft || !parked.state || !dirty(parked.state)) return;
    const unload = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', unload);
    return () => removeEventListener('beforeunload', unload);
  }, [draft]);
  // A map from the City Creator's library (`{map: id}`, MODE-004) or a map link (`{shared: 1}`, CITY-008):
  // undefined while it loads. Deleted, or a link's that a reload took away: back it goes.
  const mapId = typeof route.params?.map === 'string' ? route.params.map : null;
  const linked = route.params?.shared === 1;
  const [custom, setCustom] = useState<SharedMap | undefined>(() =>
    linked ? (toPlay.map ?? undefined) : undefined,
  );
  useEffect(() => {
    if (linked && !custom) back();
    if (!mapId) return;
    let live = true;
    const got = (m: CityConfig | undefined) =>
      live && (m ? setCustom({ config: m, rules: customRules(m) }) : back());
    void maps.get(mapId).then(
      (m) => got(m?.config),
      () => got(undefined),
    );
    return () => void (live = false);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- read once, as the screen opens
  }, [mapId, back]);
  // The run to carry on from: undefined while it loads, null for a new game (or when there's nothing to continue).
  const [from, setFrom] = useState<SaveFile | null | undefined>(() =>
    STRESS || route.params?.save === 'continue' ? undefined : null,
  );
  useEffect(() => {
    if (from !== undefined) return;
    let live = true;
    const run = STRESS && stressRun ? stressRun() : saves.load().then((f) => (f === 'old' ? null : f));
    void run.then((f) => live && setFrom(f));
    return () => void (live = false);
  }, [from]);
  // Read once, so a restart after midnight is still the challenge this screen opened with
  const [challenge] = useState(() => challengeOf(route.params));
  if (draft === null) return null;
  if (draft)
    return (
      <GameRun
        key={run}
        city={draft}
        mode="custom"
        rules={customRules(draft)}
        attempt={undefined}
        from={null}
        seed={undefined}
        restart={() => setRun((n) => n + 1)}
        playtest
      />
    );
  if (from === undefined || ((mapId || linked) && !custom)) return null;
  const mode = from ? (from.mode ?? 'classic') : custom ? 'custom' : modeOf(route.params);
  // A challenge, or a saved run of one, plays its own rules on its own seed every attempt
  const fixed = from?.world.rules.objective ? from.world : from ? null : challenge;
  return (
    <GameRun
      key={run}
      city={
        from
          ? (CITIES[from.world.cityId] ?? from.world.city) // a custom map's save carries it
          : fixed
            ? CITIES[fixed.cityId]!
            : (custom?.config ?? newCity(route.params))
      }
      mode={mode}
      // Living City is on unless City Select switched it off; a continued run keeps what it was started with
      rules={
        fixed
          ? fixed.rules
          : from
            ? from.world.rules
            : custom
              ? custom.rules
              : rulesFor(mode, route.params?.tides === 0 ? { tides: false } : {})
      }
      // The challenge this is an attempt at, for its history (DAILY-003)
      attempt={from ? from.challenge : challenge ? { kind: challenge.kind, key: challenge.key } : undefined}
      from={run === 0 ? from : null}
      // A seed link's seed is for its first run; Play again and Restart get a new one. A map link's is for every run,
      // as a challenge's is.
      seed={
        fixed
          ? fixed.seed
          : !from && custom?.seed !== undefined
            ? custom.seed
            : run === 0 && typeof route.params?.seed === 'number'
              ? route.params.seed
              : undefined
      }
      restart={() => setRun((n) => n + 1)}
    />
  );
}

interface RunProps {
  city: CityConfig;
  mode: ModeId;
  rules: ModeRules;
  attempt: RunChallenge | undefined;
  from: SaveFile | null;
  seed: number | undefined;
  restart: () => void;
  /** A City Creator playtest (CITY-005): nothing is saved, recorded or kept, and leaving goes back to the editor. */
  playtest?: boolean;
}

function GameRun({ city, mode, rules, attempt, from, seed, restart, playtest = false }: RunProps) {
  const { navigate, back } = useNav();
  const leave = playtest ? back : () => navigate('menu');
  const [menu, setMenu] = useState(false); // the pause dialog
  const [help, setHelp] = useState(false); // the shortcut sheet
  const [summary, setSummary] = useState(false); // the network summary (A11Y-004)
  const keysId = useId();
  // Behind the pause dialog the map is a still: re-blurring a canvas redrawn every frame costs ~8 ms a frame with
  // software compositing (D-89). It is redrawn once after anything that clears or restyles it.
  const still = useRef({ on: false, stale: false });
  useEffect(() => {
    still.current.on = menu;
  }, [menu]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = useRef({ w: 1, h: 1, scale: 1 }); // the canvas may report its size before the effect below runs
  const renderer = useRef<GameRenderer>(null);
  const camera = useRef<Camera>(null);
  const perfEl = useRef<HTMLPreElement>(null);
  const perf = useRef<PerfOverlay>(null);
  const ghost = useRef<Ghost>(null);
  const dropper = useRef<ReturnType<typeof dropTool>>(null);
  const [zen, setZen] = useState<ZenTool | null>(null); // Zen's station tool, when the map can be edited
  const [game, setGame] = useState<Game | null>(null);
  // What the records said at game over, and the titles of the achievements earned in the run's last moments
  const [ended, setEnded] = useState<(GameRecord & { achieved: string[] }) | null>(null);
  const [stored, setStored] = useState<IDBValidKey | null>(null); // this run's replay, once it's kept
  const [mapLink, setMapLink] = useState<string | null>(null); // a custom map's link with this run's seed (CITY-008)
  const [finished, setFinished] = useState<ReplayFile | null>(null); // the run's replay, to post (DAILY-004)
  // The dialogs pause the game and put it back as it was, so one the player had already paused stays paused.
  const held = menu || help || summary;
  useEffect(() => {
    if (!game || !held) return;
    const was = game.paused;
    game.pause();
    return () => (was ? game.pause() : game.resume());
  }, [game, held]);
  const [step, setStep] = useState(AUTO_START); // Auto's, kept for the run
  const quality = qualityFor(
    useSettings((s) => s.quality),
    step,
  );
  const [line, setLine] = useState<Id | null>(null); // picked in the line strip
  const [train, setTrain] = useState<Id | null>(null); // tapped on the map: its popover is open
  const [pulse, setPulse] = usePulseSwitches();
  const togglePulse = () => setPulse({ on: !pulse.on }); // never pauses: Pulse is a view
  // What the map just said: a refused step's reason by the pointer (toasts are the HUD's, ui/Toast). `n` restarts
  // the timer.
  const [why, setWhy] = useState<{ text: string; x: number; y: number; n: number } | null>(null);
  useEffect(() => {
    const id = why && setTimeout(() => setWhy(null), cssMs('--hold-notice'));
    if (why) announce(why.text, 1);
    return () => clearTimeout(id ?? undefined);
  }, [why]);
  useEffect(() => {
    if (renderer.current) renderer.current.view.line = line;
  }, [line]);
  const zoom = (factor: number) => {
    const c = camera.current;
    c?.zoomAt(c.w / 2, c.h / 2, factor);
  };
  // Shell keys: the HUD mounts later, so its keys shadow these (LineStrip takes Esc while a line is selected).
  useShortcuts({
    menu: () => setMenu(true),
    help: () => setHelp(true),
    summary: () => setSummary(true),
    pan: (e) => camera.current?.panBy(...PAN[e.key]!),
    zoomIn: () => zoom(ZOOM_STEP),
    zoomOut: () => zoom(1 / ZOOM_STEP),
    fit: () => camera.current?.fit({ x0: 0, y0: 0, x1: city.bounds.w, y1: city.bounds.h }),
    pulse: togglePulse,
  });
  useHotkeys({
    ...(PERF && {
      'shift+p': () => {
        const p = perf.current;
        if (!p || !perfEl.current) return;
        p.shown = !p.shown; // a newly shown overlay fills in at its next report, within 250 ms
        perfEl.current.hidden = !p.shown;
      },
    }),
  });
  useEffect(() => {
    // GameCanvas is a child, so its effect has already handed over the canvas.
    const cam = new Camera(city.bounds);
    cam.pad = inset(FIT_PAD);
    const r = createRenderer(canvas.current!, { camera: cam, theme: readTokens(), motion: motion() });
    r.resize(size.current.w, size.current.h, size.current.scale);
    const follow = () => {
      cam.autoFit = settings().autoFit;
      cam.nudge = settings().nudge;
      Object.assign(r.view, lineAids());
      still.current.stale = true; // the map behind the pause dialog shows the change
    };
    follow();
    const unfollow = subscribe(follow);
    camera.current = cam;
    renderer.current = r;
    // Theme binding: whatever changes the theme or the motion setting, the canvas follows from the next frame.
    const restyle = () => {
      refreshTokens();
      r.setTheme(readTokens(), motion());
      still.current.stale = true;
    };
    const attrs = new MutationObserver(restyle);
    attrs.observe(document.documentElement, { attributeFilter: ['data-theme', 'data-motion'] });
    const osMotion = matchMedia('(prefers-reduced-motion: reduce)');
    osMotion.addEventListener('change', restyle);
    const overlay =
      perfEl.current && createPerfOverlay(perfEl.current, () => g.world, { commits: import.meta.env.DEV });
    if (overlay) overlay.shown = PERF_ASKED;
    perf.current = overlay;
    const auto = ADAPT ? createAuto(AUTO_START, setStep) : null; // a new step resizes the canvas, not the game
    const g = createGame({
      cityId: city.id,
      city,
      rules,
      seed: seed ?? (seedParam() || crypto.getRandomValues(new Uint32Array(1))[0]!),
      ...(from && { from }),
      autoPause: () => settings().autoPause,
      renderer: {
        draw(world, alpha, dt, events) {
          if (still.current.on && !still.current.stale) return;
          still.current.stale = false;
          cam.update(dt, bboxOf(world.stations, box), urgentStation(world));
          r.draw(world, alpha, dt, events);
        },
      },
      perf: {
        frame(ms, simMs, ticks, renderMs) {
          overlay?.frame(ms, simMs, ticks, renderMs);
          if (auto && !still.current.on && settings().quality === 'auto') auto.frame(ms, simMs + renderMs);
        },
      },
      minFrameMs: () => qualityFor(settings().quality).minFrameMs,
    });
    let said = 0;
    const why = (reason: RejectReason) =>
      reason === 'noCrossing'
        ? city.crossingSkin === 'bridge'
          ? 'No bridges left'
          : 'No tunnels left'
        : (WHY[reason] ?? "Can't build that");
    const feedback = {
      explain(reason: RejectReason | null, at?: { x: number; y: number }) {
        if (reason) play('invalid');
        setWhy(reason && at ? { text: why(reason), ...at, n: ++said } : null);
      },
      // ponytail: haptics are always on; design spec §9G has no switch for them (D-88)
      added: (kind: string) => kind === 'touch' && navigator.vibrate?.(8),
      full() {
        play('invalid');
        toast(WHY.noLineSlot!);
      },
    };
    const tool = {
      world: () => g.world as World,
      camera: cam,
      view: r.view,
      commit: (cmd: Command) => g.queue(cmd),
      feedback,
    };
    const draw = drawLineTool(tool);
    const edit = editLineTool(tool);
    const drop = dropTool({
      ...tool,
      canvas: canvas.current!,
      ghost: () => ghost.current,
      say(text, at, dropped) {
        if (dropped) play('invalid');
        setWhy(text && at ? { text, ...at, n: ++said } : null);
      },
      picked: feedback.added,
      tapped: setTrain,
    });
    dropper.current = drop;
    const station =
      g.world.rules.editableMap &&
      zenStationTool({
        ...tool,
        say: (text, at) => setWhy(text && at ? { text, ...at, n: ++said } : null),
      });
    setZen(station || null);
    // A tap on an edge indicator centres its station, as the alert chip does (CANVAS-009).
    let indicated: Id | null = null;
    const indicator: Tool<Hit> = {
      onDown: (p) => (indicated = p.hit?.kind === 'chevron' ? p.hit.id : null) !== null,
      onMove() {},
      onUp(p) {
        const s = p.tap && g.world.stations.find((x) => x.id === indicated);
        if (s) cam.centreOn(s.pos);
      },
      onCancel() {},
    };
    const unhit = addHitLayer(chevronHits(r.view));
    // A tap on an edge indicator shows its station, a drag from a train moves it to another line, from a station
    // draws a line, from a tab or a leg edits one; any other drag pans. Test builds record each press's hit.
    const detach = attachInput(canvas.current!, {
      camera: cam,
      hitTest: (p, kind) => {
        const hit = hitTest(g.world, p, cam.zoom, kind === 'touch');
        if (HOOK && window.__hw) window.__hw.lastHit = { ...hit };
        return hit;
      },
      tools: station ? [station, indicator, drop, draw, edit] : [indicator, drop, draw, edit],
      onHover: (hit, at) => {
        r.view.hover = hit?.kind === 'station' ? hit.id : null;
        r.view.pointer = at ?? null;
      },
    });
    g.setSpeed(STRESS ? 4 : settings().speed);
    if (from && !STRESS) g.pause(); // a saved run was left paused: on the pause menu, or auto-paused as the tab hid (D-94)
    // Autosave (PERSIST-003): at each week's end, whenever the page is hidden or left, and when this screen goes
    // (quit, Back). Game over clears the slot instead. This history entry now means "the saved run", so a reload or
    // Back to it carries on rather than starting a new game.
    const keep = () => void (playtest || saves.save(g, mode, attempt));
    // Arrivals are heard only for stations on screen, placed left to right where they are, never hard to one side
    const spot = { x: 0, y: 0 };
    const pan = (id: Id) => {
      const s = g.world.stations.find((x) => x.id === id);
      const p = s && cam.worldToScreen(s.pos, spot);
      return !p || p.x < 0 || p.y < 0 || p.x > cam.w || p.y > cam.h ? null : (p.x / cam.w) * 1.6 - 0.8;
    };
    const unsound = g.onEvents((evs) => consume(evs, g.world, pan));
    const unbed = ambience(city.ambient, () => g.world);
    // Building with the keyboard (A11Y-003): its keys go to it while the map has focus, before the shortcuts
    const keys = keyboardRouteTool({ ...tool, pick: setLine, say: echo });
    const onKey = (e: KeyboardEvent) => void (keys.key(e) && e.preventDefault());
    const map = canvas.current!;
    map.addEventListener('keydown', onKey);
    map.addEventListener('blur', keys.exit);
    const unkeys = g.onEvents((evs) => keys.see(evs));
    const unsaid = g.onEvents((evs) => {
      for (const e of evs) {
        const said = spoken(e, g.world, city.crossingSkin, why);
        if (said) announce(...said);
      }
    });
    // Achievements (PROG-007): checked after every batch. One earned in play is a toast; at game over, the panel says.
    const progress = tracker(mode);
    let days: Set<string> | null = null; // a daily's finished days, so the streak is known when this one ends
    if (attempt?.kind === 'daily') void allRecords().then((rs) => (days = new Set(rs.keys())));
    const unsave = g.onEvents((evs) => {
      if (playtest) {
        if (evs.some((e) => e.e === 'gameOver'))
          setEnded({ isNewBest: false, best: g.world.stats.delivered, unlocked: [], achieved: [] });
        return;
      }
      const got = progress.see(evs, g.world);
      if (evs.some((e) => e.e === 'gameOver')) {
        const record = recordGame(g.world, mode);
        const run = days ? streak((k) => k === attempt!.key || days!.has(k), new Date()) : 0;
        setEnded({ ...record, achieved: [...got, ...progress.end(g.world, run)].map((a) => a.title) });
        if (attempt) void recordAttempt(attempt.key, g.world);
        const replay = replayOf(g)!; // the run is over, so there is one (D-111)
        void replays.add(replay).then(setStored);
        setFinished(replay);
        if (mode === 'custom')
          void encodeShare({ config: city, rules, seed: g.world.seed }).then(
            (h) => h && setMapLink(shareUrl(h)),
          );
      } else for (const a of got) toast(`Achievement: ${a.title}`);
      if (evs.some((e) => e.e === 'weekEnded' || e.e === 'offerEarned' || e.e === 'gameOver')) keep();
    });
    const onHidden = () => document.visibilityState === 'hidden' && keep();
    document.addEventListener('visibilitychange', onHidden);
    const leaving = () => void (playtest || saves.saveNow(g, mode, attempt));
    addEventListener('pagehide', leaving);
    if (!playtest) history.replaceState({ screen: 'game', params: { save: 'continue' } }, '');
    const unhook = exposeGame(g, cam, r.view, overlay);
    // The canvas's text summary for screen readers (design spec §11), at most every 2 s
    const describe = () => canvas.current?.setAttribute('aria-label', mapSummary(g.world));
    describe();
    const describing = setInterval(describe, SUMMARY_MS);
    // oxlint-disable-next-line react/set-state-in-effect -- the game needs the mounted canvas; one extra commit
    setGame(g);
    return () => {
      clearInterval(describing);
      setGame(null);
      keep();
      unsave();
      unsound();
      unbed();
      unsaid();
      unkeys();
      map.removeEventListener('keydown', onKey);
      map.removeEventListener('blur', keys.exit);
      document.removeEventListener('visibilitychange', onHidden);
      removeEventListener('pagehide', leaving);
      unfollow();
      detach();
      drop.abort(); // a drag from the dock
      dropper.current = null;
      unhit();
      unhook();
      g.dispose();
      attrs.disconnect();
      osMotion.removeEventListener('change', restyle);
      r.dispose();
      camera.current = renderer.current = null;
      perf.current = null;
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- city and from are fixed for a run: GameScreen keys each one
  }, []);
  useEffect(() => renderer.current?.setQuality(quality), [quality]);
  return (
    <div
      className={cx(
        'relative h-full [&>canvas]:transition-[filter] [&>canvas]:duration-(--dur-base)',
        menu && '[&>canvas]:[filter:var(--pause-filter)]',
        // Game over: the HUD fades out, and the game-over dialog makes it inert
        '[&_[data-hud]]:transition-opacity [&_[data-hud]]:duration-(--dur-base)',
        ended && '[&_[data-hud]]:opacity-0',
      )}
    >
      <GameCanvas
        keysHint={`${keysId}-keys`}
        qualityCap={quality.cap}
        onReady={(c) => (canvas.current = c)}
        onResize={(w, h, scale) => {
          size.current = { w, h, scale };
          renderer.current?.resize(w, h, scale);
          still.current.stale = true; // a resize clears the canvas
        }}
      />
      {game && (
        // Counts React commits for the performance overlay; it never reports in a production build
        <Profiler id="hud" onRender={() => perf.current?.commit()}>
          <GameContext value={game}>
            <HudLayout
              onInsets={(i) => {
                if (renderer.current) renderer.current.view.insets = i;
                // A station's whole hit area stays clear of the HUD in a fitted view (UI-019); after game over,
                // the map is framed beside the game-over panel instead
                if (camera.current && !ended) camera.current.pad = inset(HIT_PX_COARSE, i);
              }}
              topLeft={
                <>
                  <Button className="pointer-events-auto" onClick={() => setMenu(true)}>
                    Menu
                  </Button>
                  <Clock />
                </>
              }
              score={
                mode === 'zen' ? (
                  <Island className="flex min-h-10 items-center text-sm pointer-coarse:min-h-11">Zen</Island>
                ) : (
                  <>
                    <ScoreCounter lost={mode === 'endless'} />
                    <ObjectiveChip />
                  </>
                )
              }
              alert={
                <AlertChip
                  onShow={(id) => {
                    const s = game.world.stations.find((x) => x.id === id);
                    if (s) camera.current?.centreOn(s.pos);
                  }}
                />
              }
              toast={<Toasts />}
              hint={<PulseHint on={pulse.on} />}
              pulseToggle={<PulseToggle on={pulse.on} onToggle={togglePulse} />}
              pulseOn={pulse.on}
              pulse={(className) => (
                <PulsePanel
                  switches={pulse}
                  set={setPulse}
                  view={renderer.current!.view}
                  onShow={(p) => camera.current?.centreOn(p)}
                  className={className}
                />
              )}
              speed={(hidden) => (
                <SpeedControl hidden={hidden}>{zen && <ZenPanel tool={zen} />}</SpeedControl>
              )}
              {...(zen && { speedLabel: 'Zen' })}
              lines={(hidden) => <LineStrip selected={line} onSelect={setLine} hidden={hidden} />}
              stock={(hidden) => (
                <Dock
                  crossingSkin={city.crossingSkin}
                  hidden={hidden}
                  onPick={(kind, e) => dropper.current?.pick({ kind }, e)}
                />
              )}
            />
            {train !== null && (
              <TrainPopover
                key={train}
                train={train}
                camera={camera}
                canvas={canvas}
                // a popover closing as another opens (a tap on the next train) leaves that one open
                onClose={() => setTrain((t) => (t === train ? null : t))}
              />
            )}
            <UpgradeModal crossingSkin={city.crossingSkin} />
            <PauseMenu
              open={menu}
              onClose={() => setMenu(false)}
              cityName={city.name}
              onRestart={restart}
              onQuit={leave} // leaving the screen saves the run
              playtest={playtest}
              onSummary={() => setSummary(true)}
              {...(mode === 'endless' && {
                onEnd: () => {
                  setMenu(false);
                  game.queue({ t: 'run.end' });
                },
              })}
            />
            <ShortcutSheet open={help} onClose={() => setHelp(false)} />
            <NetworkSummary open={summary} onClose={() => setSummary(false)} />
            {ended && (
              <GameOver
                camera={camera}
                record={ended}
                {...(attempt
                  ? { link: challengeLink(attempt.kind, attempt.key) }
                  : mapLink && { link: mapLink })}
                onPlayAgain={restart}
                onMenu={leave}
                playtest={playtest}
                {...(SERVER && attempt && finished && { onPost: () => post(attempt, finished) })}
                {...(stored !== null && {
                  onWatch: () => navigate('replay', { id: stored as number, chapter: 'breakdown' }),
                })}
              />
            )}
          </GameContext>
        </Profiler>
      )}
      {PERF && (
        <pre
          ref={perfEl}
          hidden={!PERF_ASKED}
          aria-hidden
          data-perf
          className="pointer-events-none absolute top-20 right-4 rounded-sm bg-surface-1 px-2 py-1.5 font-sans text-xs text-text-2 tabular-nums shadow-e1 [tab-size:7ch] xl:right-6"
        />
      )}
      {why && (
        <div
          key={why.n}
          aria-hidden
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-full rounded-sm bg-text-1 px-2 py-1 text-xs whitespace-nowrap text-land shadow-e2"
          style={{ left: why.x, top: why.y - 16 }}
        >
          {why.text}
        </div>
      )}
      <Announcer />
      <p id={`${keysId}-keys`} className="sr-only">
        Press Enter to build with the keyboard.
      </p>
      <DragGhost ref={ghost} />
    </div>
  );
}
