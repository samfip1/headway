// The City Creator (CITY-001, product spec F3, design spec §9). It opens on the player's maps (CITY-006) and the ways
// to start one: an empty map, or a copy of a city the player can play. After a crash it offers the map back first. Then the map fills the screen with a bar above (name, undo, and the map's actions), the
// tools down the left and the inspector on the right, or along the bottom on a phone. The map is the game's own
// canvas, camera, renderer and input; the renderer draws the draft through a preview world, with only the layers a
// map has before anyone plays it. The map is checked after every edit (CITY-005), and Playtest plays it as a game,
// coming back to the editor as it was left. Save puts it in the library; until then, a scratch copy is kept every
// 30 s and as the page goes. A lazy chunk: it loads when first opened.
import { type ReactNode, useEffect, useReducer, useRef, useState } from 'react';
import { leaving, reducedMotion, useNav } from '@/app/nav';
import { useShortcuts } from '@/app/shortcuts';
import { CITIES } from '@/content/cities';
import { HOOK } from '@/engine/test-hook';
import { rafClock, startLoop } from '@/engine/loop';
import {
  blankDraft,
  copyOf,
  dirty,
  type EditorHit,
  type EditorState,
  open,
  parked,
  previewWorld,
  reduce,
  type Selection,
  type Tool,
  waterAt,
} from '@/features/editor/state';
import { selectTool } from '@/features/editor/tools/select';
import { stationTool } from '@/features/editor/tools/station';
import { type Brush, cornersTool, type DrawTool, drawTool, type Sketch } from '@/features/editor/tools/water';
import { downloadMap } from '@/features/editor/io';
import { type Problem, validateDraft } from '@/features/editor/validate';
import { encodeShare, shareUrl } from '@/features/share/link';
import { share } from '@/features/share/result';
import { attachInput, type Tool as ToolOf } from '@/input/attach';
import { HIT_PX, HIT_PX_COARSE, hitStation } from '@/input/hit';
import { maps, type Scratch, scratch } from '@/persist/maps';
import { get as getRecords } from '@/persist/records';
import { lineAids, subscribe, useSettings } from '@/persist/settings';
import { type Box, Camera, inset, type Insets } from '@/render/camera';
import { land } from '@/render/layers/land';
import { stations } from '@/render/layers/stations';
import { water } from '@/render/layers/water';
import { thumbnail } from '@/render/preview';
import { qualityFor } from '@/render/quality';
import { createRenderer, type GameRenderer } from '@/render/renderer';
import { readTokens, refreshTokens } from '@/render/theme';
import { MAX_NAME } from '@/sim/city';
import { customRules } from '@/sim/modes';
import type { CityConfig, Symbol, Vec } from '@/sim/types';
import { Button, IconButton } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { toast, Toasts } from '@/ui/Toast';
import { lockedBecause } from '../CitySelect';
import { GameCanvas } from '../Game/GameCanvas';
import { Island } from '../Game/HUD/Islands';
import { Inspector, RIVER_WIDTH } from './Inspector';
import { MapLibrary, when } from './MapLibrary';
import { marks } from './marks';
import { ToolRail } from './ToolRail';
import { ValidationList } from './ValidationList';

const FIT_PAD = 24;
/** How often a map with unsaved changes is copied to the scratch slot, for after a crash. */
const SCRATCH_MS = 30_000;

export default function EditorScreen() {
  // Back from a playtest, the editor opens as it was left, undo and all (CITY-005)
  const [first, setFirst] = useState<EditorState | null>(() => parked.state);
  useEffect(() => void (parked.state = null), []);
  return first ? <Workspace first={first} /> : <Start onPick={setFirst} />;
}

/** Runs `f` once the browser is idle, and within 300 ms whatever happens; after a tick where there's no idle
 *  callback (Safari). Returns a cancel. */
function whenIdle(f: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(f, { timeout: 300 });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(f, 1);
  return () => clearTimeout(id);
}

function Start({ onPick }: { onPick: (s: EditorState) => void }) {
  const { back, navigate } = useNav();
  const [records] = useState(getRecords);
  const [lost, setLost] = useState(scratch.get); // a map left with unsaved changes when the page went
  const playable = Object.values(CITIES).filter((c) => !lockedBecause(c, records.unlocked));
  // A recovered map counts as unsaved against what the library has of it, or against nothing
  const recover = async ({ draft }: Scratch) => {
    const kept = await maps.get(draft.id);
    onPick({ ...open(draft, !!kept), saved: kept?.config ?? structuredClone(draft) });
  };
  return (
    <div className="grid h-full content-start justify-items-center overflow-y-auto p-safe">
      <div className="grid w-full max-w-xl gap-6 p-6 pt-[12vh] short:pt-6">
        <div className="grid justify-items-start gap-2">
          <Button variant="ghost" size="sm" onClick={back}>
            Back
          </Button>
          <h1 className="font-display text-3xl font-bold">Map editor</h1>
        </div>
        {lost && (
          <section
            aria-labelledby="lost"
            className="grid gap-3 rounded-lg border border-accent bg-surface-1 p-4"
          >
            <div className="grid gap-1">
              <h2 id="lost" className="font-display text-lg font-bold">
                {`Unsaved changes to ${lost.draft.name}`}
              </h2>
              <p className="text-sm text-text-2">{`Last kept ${when(lost.at)}.`}</p>
            </div>
            <div className="flex gap-2">
              <Button variant="primary" autoFocus onClick={() => void recover(lost)}>
                Recover
              </Button>
              <Button
                onClick={() => {
                  scratch.clear();
                  setLost(null);
                }}
              >
                Discard
              </Button>
            </div>
          </section>
        )}
        <MapLibrary
          onOpen={(m) => onPick(open(m.config, true))}
          onPlay={(m) => navigate('game', { map: m.config.id })}
        />
        <section aria-labelledby="start" className="grid gap-2">
          <h2 id="start" className="text-micro text-text-3 uppercase">
            Start a new map
          </h2>
          <p className="text-text-2">From an empty map, or from a copy of a city you can play.</p>
          <nav aria-label="Start from" className="grid gap-2">
            <Button variant="primary" autoFocus={!lost} onClick={() => onPick(open(blankDraft()))}>
              Empty map
            </Button>
            {playable.map((c) => (
              <Button key={c.id} onClick={() => onPick(open(copyOf(c)))}>
                Copy {c.name}
              </Button>
            ))}
          </nav>
        </section>
      </div>
    </div>
  );
}

const glyph = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;
const UNDO = <path {...glyph} d="M7 4 3.5 7.5 7 11M3.5 7.5H12a4.5 4.5 0 0 1 0 9H8" />;
const REDO = <path {...glyph} d="M13 4l3.5 3.5L13 11M16.5 7.5H8a4.5 4.5 0 0 0 0 9h4" />;
const Glyph = ({ d }: { d: ReactNode }) => (
  <svg width={20} height={20} viewBox="0 0 20 20" aria-hidden>
    {d}
  </svg>
);

function Workspace({ first }: { first: EditorState }) {
  const { back, navigate } = useNav();
  const [s, dispatch] = useReducer(reduce, first);
  const draft = s.history.present;
  const bounds = first.history.present.bounds;
  const [tool, setTool] = useState<Tool>('select');
  const [kind, setKind] = useState<Symbol>('res'); // what the station tool places
  const [brush, setBrush] = useState<Brush>({ mode: 'corners', width: RIVER_WIDTH.start });
  const [asking, setAsking] = useState(false);
  const qualityCap = useSettings((x) => qualityFor(x.quality).cap);
  // What the map's loop and input read: the latest of each, without restarting them. The preview world is the
  // draft's, except while a drag moves its stations.
  const live = useRef({
    draft,
    selection: s.selection,
    tool,
    kind,
    brush,
    marquee: null as Box | null,
    sketch: null as Sketch | null,
    hover: null as Vec | null,
    shift: false,
    alt: false,
  });
  useEffect(() => void Object.assign(live.current, { draft, selection: s.selection, tool, kind, brush }));
  const drawing = useRef<DrawTool>(null);
  const [preview] = useState(() => previewWorld(first.history.present));
  const world = useRef(preview);
  useEffect(() => void (world.current = previewWorld(draft)), [draft]);

  const canvas = useRef<HTMLCanvasElement>(null);
  const size = useRef({ w: 1, h: 1, scale: 1 });
  const renderer = useRef<GameRenderer>(null);
  const top = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const cam = new Camera(bounds);
    cam.autoFit = cam.nudge = false;
    const motion = () => (reducedMotion() ? 'reduced' : 'full');
    const r = createRenderer(canvas.current!, {
      camera: cam,
      theme: readTokens(),
      motion: motion(),
      layers: { world: [land, water, stations, marks(() => live.current)], screen: [] },
    });
    r.resize(size.current.w, size.current.h, size.current.scale);
    renderer.current = r;
    const restyle = () => {
      refreshTokens();
      r.setTheme(readTokens(), motion());
    };
    const attrs = new MutationObserver(restyle);
    attrs.observe(document.documentElement, { attributeFilter: ['data-theme', 'data-motion'] });
    const aids = () => Object.assign(r.view, lineAids());
    aids();
    const unaids = subscribe(aids);

    const loop = startLoop(rafClock, (ms) => {
      cam.update(ms / 1000, null);
      r.draw(world.current, 0, ms / 1000);
    });
    // Shift keeps stations and corners to the grid, held while placing or dragging; Alt-click takes a corner away
    const keys = (e: KeyboardEvent) => void Object.assign(live.current, { shift: e.shiftKey, alt: e.altKey });
    const blur = () => void Object.assign(live.current, { shift: false, alt: false });
    addEventListener('keydown', keys);
    addEventListener('keyup', keys);
    addEventListener('blur', blur);
    // The tools take presses through the game's gesture recogniser; with Pan, no tool does, so every drag pans.
    const pick = (selection: Selection) => dispatch({ t: 'select', selection });
    const shift = () => live.current.shift;
    const select = selectTool({
      world: () => world.current,
      selection: () => live.current.selection,
      shift,
      pick,
      move: (ids, by) => dispatch({ t: 'stations.move', ids, by }),
      marquee: (box) => void (live.current.marquee = box),
      restore: () => void (world.current = previewWorld(live.current.draft)),
    });
    const place = stationTool({
      camera: cam,
      city: () => live.current.draft,
      shift,
      pick,
      add: (pos) => dispatch({ t: 'station.add', pos, symbol: live.current.kind }),
    });
    const draw = drawTool({
      camera: cam,
      city: () => live.current.draft,
      brush: () => live.current.brush,
      shift,
      pick,
      sketch: (sketch) => void (live.current.sketch = sketch),
      add: (poly) => dispatch({ t: 'water.add', poly }),
    });
    drawing.current = draw;
    const corners = cornersTool({
      camera: cam,
      world: () => world.current,
      draft: () => live.current.draft,
      editing: () => {
        const { selection, tool } = live.current;
        return selection?.kind === 'water' && (tool === 'select' || tool === 'water')
          ? selection.index
          : null;
      },
      shift,
      alt: () => live.current.alt,
      set: (index, poly) => dispatch({ t: 'water.set', index, poly }),
      restore: () => void (world.current = previewWorld(live.current.draft)),
    });
    const only = (t: Tool, tool: ToolOf<EditorHit>): ToolOf<EditorHit> => ({
      ...tool,
      onDown: (p) => live.current.tool === t && tool.onDown(p),
    });
    const detach = attachInput<EditorHit>(canvas.current!, {
      camera: cam,
      hitTest: (p, kind) => {
        const h = hitStation(world.current, p, (kind === 'touch' ? HIT_PX_COARSE : HIT_PX) / cam.zoom);
        if (h?.kind === 'station') return { kind: 'station', index: h.id - 1 }; // ids are 1, 2, 3… in order
        const index = waterAt(live.current.draft, p);
        return index === null ? null : { kind: 'water', index };
      },
      tools: [corners, only('select', select), only('station', place), only('water', draw)],
      onHover: (_, at) => void (live.current.hover = at ?? null),
    });

    // The map is framed clear of the bars, the rail and the inspector: whole at first, and kept clear after.
    let framed = false;
    const ro = new ResizeObserver(() => {
      const c = canvas.current!.getBoundingClientRect();
      const along = (el: HTMLElement | null) => el!.getBoundingClientRect();
      const [t, l, i] = [along(top.current), along(rail.current), along(side.current)];
      const below = i.top > t.bottom + FIT_PAD; // the inspector is along the bottom (a phone)
      const insets: Insets = {
        top: t.bottom - c.top,
        left: l.right - c.left,
        right: below ? 0 : c.right - i.left,
        bottom: below ? c.bottom - i.top : 0,
      };
      cam.pad = inset(FIT_PAD, insets);
      r.view.insets = insets;
      if (!framed) cam.fit({ x0: 0, y0: 0, x1: bounds.w, y1: bounds.h });
      framed = true;
    });
    for (const el of [canvas.current!, top.current!, rail.current!, side.current!]) ro.observe(el);

    const hw = HOOK ? window.__hw : undefined;
    if (hw) {
      hw.camera = cam;
      hw.editor = { draft: () => live.current.draft, selection: () => live.current.selection };
    }
    return () => {
      if (hw) delete hw.editor;
      if (hw?.camera === cam) delete hw.camera;
      ro.disconnect();
      detach();
      removeEventListener('keydown', keys);
      removeEventListener('keyup', keys);
      removeEventListener('blur', blur);
      loop.stop();
      attrs.disconnect();
      unaids();
      r.dispose();
      renderer.current = null;
    };
  }, [first, bounds]);

  // The map check (CITY-005) runs when the browser is idle after each edit: well under the 300 ms allowed, so in
  // one go. Until it has checked the latest draft, it counts as unchecked.
  const [check, setCheck] = useState<{ draft: CityConfig; problems: Problem[] } | null>(null);
  useEffect(() => whenIdle(() => setCheck({ draft, problems: validateDraft(draft) })), [draft]);
  const problems = check?.draft === draft ? check.problems : null;
  const ready = problems?.length === 0;
  const playtest = () => {
    parked.state = s;
    navigate('game', { playtest: 1 });
  };
  // Save (CITY-006): into the library under the map's id, with a picture of it. Only a map that passes the check.
  const [saving, setSaving] = useState(false);
  const save = async () => {
    const saved = draft;
    setSaving(true);
    try {
      const at = Date.now();
      const old = s.stored ? await maps.get(saved.id) : undefined;
      await maps.put({
        v: 1,
        config: saved,
        meta: { created: old?.meta.created ?? at, updated: at, thumbnail: thumbnail(saved) },
      });
      dispatch({ t: 'saved', draft: saved });
      toast('Saved');
    } catch (e) {
      console.warn("The map couldn't be saved:", e);
      toast("The map couldn't be saved");
    } finally {
      setSaving(false);
    }
  };

  // Share (CITY-008): the map and its rules as a link, by the share sheet or the clipboard. A map too big for a link
  // goes as a file instead, and the dialog says why.
  const [tooBig, setTooBig] = useState(false);
  const shareMap = async () => {
    const hash = await encodeShare({ config: draft, rules: customRules(draft) });
    if (!hash) return setTooBig(true);
    const how = await share(`Linesmith · ${draft.name} · a map to play`, shareUrl(hash));
    if (how === 'copied') toast('Link copied');
    if (how === 'failed') toast("The link couldn't be copied");
  };

  useEffect(() => {
    canvas.current!.style.cursor = tool === 'pan' ? 'grab' : tool === 'select' ? '' : 'crosshair';
    drawing.current?.drop(); // a shape on its way goes when the tool or the brush changes
  }, [tool, brush.mode]);

  // Leaving with changes asks first: the browser's back and Back here (D-143), and closing or reloading the tab.
  const unsaved = dirty(s);
  // While there are unsaved changes, a scratch copy every 30 s and as the page goes (CITY-006). With none (saved, or
  // undone back to how it opened) there's nothing to recover. A playtest leaves the editor with changes, so its copy
  // stays: a crash in the playtest loses nothing either.
  useEffect(() => {
    if (!unsaved) return scratch.clear();
    const keep = () => scratch.put(live.current.draft);
    const hidden = () => document.visibilityState === 'hidden' && keep();
    const every = setInterval(keep, SCRATCH_MS);
    addEventListener('pagehide', keep);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      clearInterval(every);
      removeEventListener('pagehide', keep);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [unsaved]);
  useEffect(() => {
    if (!unsaved) return;
    leaving.ask = () => setAsking(true);
    const unload = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', unload);
    return () => {
      leaving.ask = null;
      removeEventListener('beforeunload', unload);
    };
  }, [unsaved]);
  const leave = () => {
    leaving.ask = null;
    scratch.clear(); // the player chose to drop the changes
    back();
  };

  const sel = s.selection;
  const remove = () =>
    sel?.kind === 'water'
      ? dispatch({ t: 'water.delete', index: sel.index })
      : sel && dispatch({ t: 'stations.delete', ids: sel.ids });
  useShortcuts({
    undo: () => drawing.current?.back() || dispatch({ t: 'undo' }), // while drawing, the last corner
    redo: () => dispatch({ t: 'redo' }),
    deletePicked: remove,
    cancel: () => drawing.current?.drop() || dispatch({ t: 'select', selection: null }),
  });

  return (
    <div className="relative h-full">
      <GameCanvas
        label={`Map of ${draft.name}`}
        qualityCap={qualityCap}
        onReady={(c) => (canvas.current = c)}
        onResize={(w, h, scale) => {
          size.current = { w, h, scale };
          renderer.current?.resize(w, h, scale);
        }}
      />
      <div className="pointer-events-none absolute inset-0 flex flex-col p-safe">
        <div ref={top} className="px-2 pt-2 md:px-4 md:pt-4">
          <Island className="flex flex-wrap items-center gap-2 py-1.5 pl-1.5">
            <Button variant="ghost" size="sm" onClick={back}>
              Back
            </Button>
            <input
              key={draft.name} // an undone rename shows
              defaultValue={draft.name}
              aria-label="Map name"
              maxLength={MAX_NAME}
              spellCheck={false}
              onBlur={(e) => {
                const name = e.currentTarget.value;
                if (!name.trim()) e.currentTarget.value = draft.name;
                dispatch({ t: 'rename', name });
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') e.currentTarget.value = draft.name;
                if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
              }}
              className="h-8 w-44 min-w-0 rounded-sm border border-transparent bg-transparent px-2 font-display pointer-coarse:h-11 text-lg font-bold outline-offset-1 hover:border-hairline focus-visible:border-hairline focus-visible:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent-strong md:w-56"
            />
            <div className="flex gap-1">
              <IconButton
                size="sm"
                label="Undo"
                disabled={!s.history.past.length}
                onClick={() => dispatch({ t: 'undo' })}
              >
                <Glyph d={UNDO} />
              </IconButton>
              <IconButton
                size="sm"
                label="Redo"
                disabled={!s.history.future.length}
                onClick={() => dispatch({ t: 'redo' })}
              >
                <Glyph d={REDO} />
              </IconButton>
            </div>
            <div className="ml-auto flex flex-wrap gap-1">
              <ValidationList
                problems={problems}
                onPick={(selection) => dispatch({ t: 'select', selection })}
              />
              <Button size="sm" disabled={!ready} onClick={playtest}>
                Playtest
              </Button>
              {/* Only a map that passes the check is saved or shared */}
              <Button
                size="sm"
                variant="primary"
                disabled={!ready || saving || (s.stored && !unsaved)}
                onClick={() => void save()}
              >
                {s.stored && !unsaved ? 'Saved' : 'Save'}
              </Button>
              <Button size="sm" disabled={!ready} onClick={() => void shareMap()}>
                Share
              </Button>
            </div>
          </Island>
        </div>
        <div className="relative min-h-0 flex-1 p-2 md:p-4">
          <div ref={rail} className="absolute top-2 left-2 md:top-4 md:left-4">
            <ToolRail tool={tool} onTool={setTool} />
          </div>
          <div
            ref={side}
            className="absolute right-2 bottom-2 left-16 md:top-4 md:right-4 md:bottom-auto md:left-auto md:w-64"
          >
            <Inspector
              draft={draft}
              selection={s.selection}
              tool={tool}
              kind={kind}
              onKind={setKind}
              brush={brush}
              onBrush={setBrush}
              dispatch={dispatch}
              onDelete={remove}
            />
          </div>
        </div>
      </div>
      <Toasts className="pointer-events-none absolute inset-x-0 top-20 md:top-24" />
      <Dialog
        open={tooBig}
        onClose={() => setTooBig(false)}
        size="sm"
        title="Too big for a link"
        description="This map has too much water detail to fit in a link that chat apps won't cut short. Send it as a map file instead: whoever gets it can import it in the map editor."
        footer={
          <>
            <Button onClick={() => setTooBig(false)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={() => {
                downloadMap(draft);
                setTooBig(false);
              }}
            >
              Export file
            </Button>
          </>
        }
      />
      <Dialog
        open={asking}
        onClose={() => setAsking(false)}
        size="sm"
        title="Leave this map?"
        description="It hasn't been saved, so your changes will be lost."
        footer={
          <>
            <Button autoFocus onClick={() => setAsking(false)}>
              Keep editing
            </Button>
            <Button variant="danger" onClick={leave}>
              Leave
            </Button>
          </>
        }
      />
    </div>
  );
}
