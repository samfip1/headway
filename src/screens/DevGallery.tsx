// Design-system gallery, `?dev=ui` (UI-006): every token, component and state, in whichever theme is picked at
// the top. It is the baseline for visual QA. Dev and test builds only: App loads it lazily behind a build-time
// flag, so production bundles don't contain it.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { reducedMotion } from '@/app/nav';
import { HeatLegend } from '@/features/pulse/HeatLegend';
import { Camera } from '@/render/camera';
import { crowding } from '@/render/layers/crowding';
import { edgeIndicators } from '@/render/layers/edge-indicators';
import { land } from '@/render/layers/land';
import { lines } from '@/render/layers/lines';
import { passengers } from '@/render/layers/passengers';
import { stations } from '@/render/layers/stations';
import { water } from '@/render/layers/water';
import { LINE_NAMES, LINE_PATTERNS } from '@/render/line-styles';
import { createRenderer, type GameRenderer, type LayerFactory, type View } from '@/render/renderer';
import { GLYPH_PATHS, type Glyph } from '@/render/symbols';
import { COLOR_TOKENS, LINE_COUNT, readTokens, refreshTokens } from '@/render/theme';
import { SYMBOLS } from '@/sim/city';
import { fixtureCity, makeWorld } from '@/sim/testing';
import type { CityConfig, Symbol as District, World } from '@/sim/types';
import { Badge, type BadgeTone } from '@/ui/Badge';
import { Button, IconButton, type ButtonSize, type ButtonVariant } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Dialog } from '@/ui/Dialog';
import { Kbd } from '@/ui/Kbd';
import { LineSwatch, SWATCH } from '@/ui/LineSwatch';
import { Popover } from '@/ui/Popover';
import { Segmented } from '@/ui/Segmented';
import { Select } from '@/ui/Select';
import { Sheet } from '@/ui/Sheet';
import { Slider } from '@/ui/Slider';
import { Spinner } from '@/ui/Spinner';
import { Stat } from '@/ui/Stat';
import { Switch } from '@/ui/Switch';
import { Symbol } from '@/ui/Symbol';
import { Tooltip } from '@/ui/Tooltip';

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="grid gap-4">
      <h2 id={`${id}-h`} className="font-display text-xl font-bold">
        <a href={`#${id}`}>{title}</a>
      </h2>
      {children}
    </section>
  );
}

function FormControls() {
  const [speed, setSpeed] = useState(100);
  const [music, setMusic] = useState(true);
  const [labels, setLabels] = useState(false);
  const [hand, setHand] = useState<'left' | 'right'>('right');
  const [theme, setTheme] = useState<'dusk' | 'daylight' | 'contrast'>('dusk');
  const [city, setCity] = useState('verrow');
  const pct = (v: number) => `${v} %`;
  return (
    <Section id="form-controls" title="Form controls">
      <div className="grid max-w-md gap-6">
        <Slider label="Passenger rate" value={speed} onChange={setSpeed} min={0} max={200} format={pct} />
        <Slider label="Volume (disabled)" value={40} onChange={() => {}} disabled format={pct} />
        <Slider
          label="Week length"
          value={3}
          onChange={() => {}}
          min={1}
          max={10}
          error="Shorter than one day."
          hint="In days."
        />
        <Switch label="Music" checked={music} onChange={setMusic} />
        <Switch
          label="Station names"
          checked={labels}
          onChange={setLabels}
          hint="Shown at zoom 1 and closer."
        />
        <Switch label="Haptics (disabled)" checked={false} onChange={() => {}} disabled />
        <Switch label="Cloud saves" checked onChange={() => {}} error="Sign in first." />
        <Segmented
          label="Handedness"
          options={[
            { value: 'left', label: 'Left' },
            { value: 'right', label: 'Right' },
          ]}
          value={hand}
          onChange={setHand}
        />
        <Segmented
          label="Map labels"
          options={[
            { value: 'dusk', label: 'Off' },
            { value: 'daylight', label: 'Stations' },
            { value: 'contrast', label: 'Stations and lines' },
          ]}
          value={theme}
          onChange={setTheme}
        />
        <Segmented
          label="Mode (one locked)"
          options={[
            { value: 'classic', label: 'Classic' },
            { value: 'zen', label: 'Zen', disabled: true },
          ]}
          value="classic"
          onChange={() => {}}
          error="Pick a mode."
        />
        <Segmented
          label="Speed (disabled)"
          options={[
            { value: '1', label: '1×' },
            { value: '2', label: '2×' },
          ]}
          value="1"
          onChange={() => {}}
          disabled
        />
        <Select label="City" value={city} onChange={(e) => setCity(e.currentTarget.value)}>
          <option value="verrow">Verrow</option>
          <option value="port-calla">Port Calla</option>
        </Select>
        <Select label="Language (disabled)" disabled defaultValue="en">
          <option value="en">English</option>
        </Select>
        <Select label="Seed" defaultValue="" error="Choose a seed.">
          <option value="">None</option>
          <option value="daily">Today's</option>
        </Select>
      </div>
    </Section>
  );
}

function Overlays() {
  return (
    <Section id="overlays" title="Tooltips and popovers">
      <div className="flex flex-wrap items-center gap-3">
        <Tooltip content="Pause the clock" kbd="Space">
          <Button>Pause</Button>
        </Tooltip>
        <Tooltip content="No locomotives left this week" side="bottom">
          <Button aria-disabled>Add train</Button>
        </Tooltip>
        <Popover trigger={<Button>Line options</Button>} label="Line options">
          <div className="grid gap-1">
            <Button variant="ghost" size="sm">
              Rename
            </Button>
            <Button variant="ghost" size="sm">
              Remove line
            </Button>
          </div>
        </Popover>
        <span className="ml-auto">
          <Popover trigger={<Button>Edge</Button>} label="Near the edge">
            <p className="w-72">This panel opens by the right edge and stays on screen at 360 px.</p>
          </Popover>
        </span>
      </div>
      <p className="text-sm text-text-2">
        Keys: <Kbd>Space</Kbd> <Kbd>Esc</Kbd> <Kbd>1</Kbd>
      </p>
    </Section>
  );
}

const TONES: BadgeTone[] = ['neutral', 'accent', 'success', 'warning', 'danger'];

function Cards() {
  const [picked, setPicked] = useState('verrow');
  return (
    <Section id="cards" title="Cards, badges and stats">
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <h3 className="font-display text-lg font-bold">Static card</h3>
          <p className="text-sm text-text-2">Not selectable.</p>
        </Card>
        {['verrow', 'port-calla'].map((c) => (
          <Card key={c} selected={picked === c} onClick={() => setPicked(c)}>
            <h3 className="font-display text-lg font-bold">{c === 'verrow' ? 'Verrow' : 'Port Calla'}</h3>
            <p className="text-sm text-text-2">{picked === c ? 'Selected.' : 'Selectable.'}</p>
          </Card>
        ))}
        <Card selected={false} disabled>
          <h3 className="font-display text-lg font-bold">Disabled</h3>
        </Card>
        <Card selected={false} locked="Reach week 4 in Verrow">
          <h3 className="font-display text-lg font-bold">Locked city</h3>
        </Card>
      </div>
      <div className="flex flex-wrap gap-2">
        {TONES.map((t) => (
          <Badge key={t} tone={t}>
            {t}
          </Badge>
        ))}
      </div>
      <div className="flex flex-wrap gap-8">
        <Stat label="Passengers" value="1,284" delta={112} />
        <Stat label="Wait" value="18 s" delta={-4} lowerIsBetter formatDelta={(n) => `${n} s`} />
        <Stat label="Lines" value="5" delta={-1} />
        <Stat label="Week" value="7" />
      </div>
    </Section>
  );
}

const TYPE_SCALE = ['micro', 'xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', 'display'] as const;
const SPACING = [1, 2, 3, 4, 6, 8, 12, 16]; // × 4 px
const RADII = ['xs', 'sm', 'md', 'lg', 'xl', 'pill'] as const;
const DURATIONS = ['instant', 'fast', 'base', 'slow', 'epic'] as const;
const EASES = ['standard', 'enter', 'exit'] as const;

function Swatch({ token }: { token: string }) {
  return (
    <div className="grid gap-1 text-xs">
      <span className="h-10 rounded-sm border border-hairline" style={{ background: `var(--${token})` }} />
      <code className="text-text-2">--{token}</code>
    </div>
  );
}

function Colours() {
  return (
    <Section id="colours" title="Colours">
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
        {COLOR_TOKENS.map((t) => (
          <Swatch key={t} token={t} />
        ))}
      </div>
      <div className="grid grid-cols-4 gap-3 sm:grid-cols-7">
        {Array.from({ length: LINE_COUNT }, (_, i) => (
          <div key={i} className="grid gap-1 text-xs">
            <span className="h-10 rounded-sm" style={{ background: `var(--line-${i + 1})` }} />
            <span className="text-text-2">
              {i + 1} {LINE_NAMES[i]}
            </span>
          </div>
        ))}
      </div>
      <div className="grid max-w-xs gap-1 text-xs">
        <span className="text-text-2">Pulse heat (§4.3)</span>
        <HeatLegend />
      </div>
    </Section>
  );
}

function Typography() {
  return (
    <Section id="type" title="Type">
      <div className="grid gap-2">
        {TYPE_SCALE.map((t) => (
          <div key={t} className="flex items-baseline gap-4 overflow-hidden">
            <code className="w-16 shrink-0 text-xs text-text-3">{t}</code>
            <span
              className={
                t === 'display' || t === '3xl'
                  ? 'font-display font-bold whitespace-nowrap'
                  : 'whitespace-nowrap'
              }
              style={{ fontSize: `var(--text-${t})`, lineHeight: `var(--text-${t}--line-height)` }}
            >
              {t === 'micro' ? 'PLATFORM 2' : 'Verrow Central 0123456789'}
            </span>
          </div>
        ))}
        <p className="text-sm text-text-2">
          Changing numbers use Overpass with{' '}
          <span className="tabular-nums">tabular figures: 1,111 / 8,888</span>.
        </p>
      </div>
    </Section>
  );
}

function Shape() {
  return (
    <Section id="shape" title="Spacing, radius and elevation">
      <div className="grid gap-2">
        {SPACING.map((n) => (
          <div key={n} className="flex items-center gap-4 text-xs text-text-3">
            <code className="w-10">{n * 4}px</code>
            <span className="h-3 bg-accent" style={{ width: `${n * 0.25}rem` }} />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-4">
        {RADII.map((r) => (
          <div key={r} className="grid justify-items-center gap-1 text-xs text-text-3">
            <span
              className="size-14 border border-hairline bg-surface-2"
              style={{ borderRadius: `var(--radius-${r})` }}
            />
            {r}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-6">
        {['e1', 'e2', 'e3'].map((e) => (
          <div
            key={e}
            className="grid size-24 place-items-center rounded-lg bg-surface-2 text-xs text-text-2"
            style={{ boxShadow: `var(--${e})` }}
          >
            {e}
          </div>
        ))}
      </div>
    </Section>
  );
}

function Motion() {
  const [on, setOn] = useState(false);
  return (
    <Section id="motion" title="Motion">
      <Button onClick={() => setOn(!on)} className="justify-self-start">
        Play
      </Button>
      <div className="grid gap-2">
        {DURATIONS.map((d) => (
          <Track key={d} label={`--dur-${d}`} on={on} style={{ transitionDuration: `var(--dur-${d})` }} />
        ))}
        {EASES.map((e) => (
          <Track
            key={e}
            label={`ease-${e}`}
            on={on}
            style={{ transitionDuration: 'var(--dur-slow)', transitionTimingFunction: `var(--ease-${e})` }}
          />
        ))}
      </div>
    </Section>
  );
}

function Track({ label, on, style }: { label: string; on: boolean; style: CSSProperties }) {
  return (
    <div className="flex items-center gap-4">
      <code className="w-28 shrink-0 text-xs text-text-3">{label}</code>
      <div className="relative h-3 flex-1 rounded-pill bg-surface-3">
        <span
          className="absolute top-0 left-0 h-3 w-8 rounded-pill bg-accent transition-[left]"
          style={{ ...style, left: on ? 'calc(100% - 2rem)' : 0 }}
        />
      </div>
    </div>
  );
}

const VARIANTS: ButtonVariant[] = ['primary', 'secondary', 'ghost', 'danger'];
const SIZES: ButtonSize[] = ['sm', 'md', 'lg'];

function Buttons() {
  return (
    <Section id="buttons" title="Buttons">
      {VARIANTS.map((v) => (
        <div key={v} className="flex flex-wrap items-center gap-2">
          <code className="w-20 text-xs text-text-3">{v}</code>
          {SIZES.map((s) => (
            <Button key={s} variant={v} size={s}>
              {s}
            </Button>
          ))}
          <Button variant={v} icon={<Symbol kind="loco" />}>
            Icon
          </Button>
          <Button variant={v} kbd="Space">
            Kbd
          </Button>
          <Button variant={v} loading>
            Loading
          </Button>
          <Button variant={v} icon={<Symbol kind="car" />} loading>
            Loading
          </Button>
          <Button variant={v} disabled>
            Disabled
          </Button>
          <Button variant={v} aria-disabled>
            Aria-disabled
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <code className="w-20 text-xs text-text-3">icon</code>
        {SIZES.map((s) => (
          <IconButton key={s} size={s} label={`Add carriage (${s})`}>
            <Symbol kind="car" />
          </IconButton>
        ))}
        <IconButton label="Add carriage (disabled)" disabled>
          <Symbol kind="car" />
        </IconButton>
        <span className="ml-2 inline-flex size-6 text-text-2 [&_svg]:size-6">
          <Spinner />
        </span>
      </div>
    </Section>
  );
}

function Dialogs() {
  const [dialog, setDialog] = useState<'none' | 'dialog' | 'locked' | 'sheet'>('none');
  const close = () => setDialog('none');
  return (
    <Section id="dialogs" title="Dialogs and sheets">
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setDialog('dialog')}>Open dialog</Button>
        <Button onClick={() => setDialog('locked')}>Open non-dismissible dialog</Button>
        <Button onClick={() => setDialog('sheet')}>Open sheet</Button>
      </div>
      <Dialog
        open={dialog === 'dialog'}
        onClose={close}
        title="Restart this city?"
        description="Your current network and score are lost."
        footer={
          <>
            <Button onClick={close}>Cancel</Button>
            <Button variant="primary" onClick={close}>
              Restart
            </Button>
          </>
        }
      >
        <Switch label="Keep the same seed" checked onChange={() => {}} />
      </Dialog>
      <Dialog
        open={dialog === 'locked'}
        onClose={close}
        dismissible={false}
        title="Week 3 is over"
        footer={
          <Button variant="primary" onClick={close}>
            Continue
          </Button>
        }
      >
        <p className="text-sm text-text-2">Pick one upgrade to continue.</p>
      </Dialog>
      <Sheet open={dialog === 'sheet'} onClose={close} title="Pulse" description="How the network is doing.">
        <div className="grid gap-4">
          <Stat label="Passengers" value="1,284" />
          <Button onClick={close}>Close</Button>
        </div>
      </Sheet>
    </Section>
  );
}

function Glyphs() {
  return (
    <Section id="symbols" title="Symbols">
      {[10, 14, 20, 32].map((size) => (
        <div key={size} className="flex flex-wrap items-center gap-3">
          <code className="w-10 text-xs text-text-3">{size}px</code>
          {(Object.keys(GLYPH_PATHS) as Glyph[]).map((g) => (
            <Symbol key={g} kind={g} size={size} label={g} />
          ))}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <code className="w-10 text-xs text-text-3">map</code>
        {(Object.keys(GLYPH_PATHS) as Glyph[]).slice(0, 9).map((g) => (
          <Symbol key={g} kind={g} size={28} fill="var(--land)" stroke="var(--text-1)" strokeWidth={2.5} />
        ))}
      </div>
    </Section>
  );
}

const NO_LAYERS: LayerFactory[] = [];

/** Real map layers on their own canvas, following the gallery's theme and motion settings. `view` is applied on
 * every render, so toggles change the running map; a new world, size or zoom starts a new renderer. */
function MapCanvas({
  world,
  layers,
  zoom,
  width,
  height,
  view,
  screen = NO_LAYERS,
}: {
  world: World;
  layers: LayerFactory[];
  screen?: LayerFactory[];
  zoom: number;
  width: number;
  height: number;
  view?: Partial<Pick<View, 'hover' | 'selected' | 'line' | 'patterns'>>;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<GameRenderer>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const dpr = Math.min(2, devicePixelRatio);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const camera = new Camera(world.city.bounds);
    const motion = () => (reducedMotion() ? 'reduced' : 'full');
    const r = createRenderer(canvas, {
      camera,
      theme: readTokens(),
      motion: motion(),
      layers: { world: layers, screen },
    });
    r.resize(width, height, dpr);
    camera.zoom = zoom;
    renderer.current = r;
    const restyle = () => {
      refreshTokens();
      r.setTheme(readTokens(), motion());
    };
    const attrs = new MutationObserver(restyle);
    attrs.observe(document.documentElement, { attributeFilter: ['data-theme', 'data-motion'] });
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      r.draw(world, 0, Math.max(0, Math.min(0.25, (now - last) / 1000))); // rAF time can precede `last`
      last = now;
      frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
      attrs.disconnect();
      r.dispose();
      renderer.current = null;
    };
  }, [world, layers, screen, zoom, width, height]);
  useEffect(() => {
    if (renderer.current) Object.assign(renderer.current.view, view); // after the one above, on every render
  });
  return <canvas ref={ref} style={{ width, height }} className="block rounded-md" aria-hidden />;
}

const STATION_LAYERS = [stations];

/**
 * The real stations layer (CANVAS-005) at one zoom: all nine symbols, then a residential station hovered, one
 * selected and an interchange. Stations sit 48 CSS px apart at small zooms, further at large ones.
 */
function StationStrip({ zoom }: { zoom: number }) {
  const gap = Math.max(48, 30 * zoom);
  const width = gap * (SYMBOLS.length + 3);
  const height = Math.max(56, 36 * zoom);
  const world = useMemo(() => {
    const at = (i: number) => ((i + 0.5) * gap) / zoom;
    const symbols: typeof SYMBOLS = [...SYMBOLS, 'res', 'res', 'res'];
    const w = makeWorld({
      city: { ...fixtureCity(), water: [], bounds: { w: width / zoom, h: height / zoom } },
      stations: symbols.map((sym, i) => [sym, at(i), height / 2 / zoom] as const),
    });
    w.stations.at(-1)!.interchange = true;
    return w;
  }, [gap, height, width, zoom]);
  const [hovered, picked] = world.stations.slice(-3);
  return (
    <MapCanvas
      world={world}
      layers={STATION_LAYERS}
      zoom={zoom}
      width={width}
      height={height}
      view={{ hover: hovered!.id, selected: picked!.id }}
    />
  );
}

function Stations() {
  const [run, setRun] = useState(0);
  return (
    <Section id="stations" title="Stations">
      <p className="text-sm text-text-2">
        The map's own drawing at zoom 0.35, 1 and 3: the nine districts, then hovered, selected and
        interchange.
      </p>
      <Button className="justify-self-start" onClick={() => setRun((n) => n + 1)}>
        Replay pop-in
      </Button>
      {[0.35, 1, 3].map((zoom) => (
        <div key={`${zoom}-${run}`} className="grid gap-1 overflow-x-auto">
          <code className="text-xs text-text-3">zoom {zoom}</code>
          <StationStrip zoom={zoom} />
        </div>
      ))}
    </Section>
  );
}

const CROWD_LAYERS = [stations, crowding, passengers];
const EDGE_LAYERS = [stations, crowding];
const EDGE_SCREEN = [edgeIndicators];
const CROWDS = [0.25, 0.5, 0.8, 1];

/** Stations from `spec` with their timers set, and `queue` passengers waiting at each (the first 6 within capacity). */
function crowdWorld(spec: [District, number, number, number][], bounds: { w: number; h: number }, queue = 0) {
  const w = makeWorld({
    city: { ...fixtureCity(), water: [], bounds },
    stations: spec.map(([sym, x, y]) => [sym, x, y] as const),
  });
  w.stations.forEach((s, i) => {
    s.crowd = spec[i]![3];
    for (let k = 0; k < queue; k++)
      s.waiting.push({ id: w.nextId++, dest: SYMBOLS[(k + 1) % SYMBOLS.length]!, origin: s.id, bornTick: 0 });
  });
  return w;
}

/**
 * The real crowding layer (CANVAS-009) at one zoom: a plain station, a landmark and an interchange at 25, 50, 80
 * and 100 %, each with an overflowing queue.
 */
function CrowdStrip({ zoom }: { zoom: number }) {
  const gap = Math.max(150, 130 * zoom);
  const width = gap * CROWDS.length;
  const height = Math.max(150, 160 * zoom);
  const world = useMemo(() => {
    const rows: [District, number][] = [
      ['res', 0.2],
      ['air', 0.5],
      ['ret', 0.8],
    ];
    const w = crowdWorld(
      rows.flatMap(([sym, f]) =>
        CROWDS.map(
          (c, i) =>
            [sym, ((i + 0.3) * gap) / zoom, (f * height) / zoom, c] as [District, number, number, number],
        ),
      ),
      { w: width / zoom, h: height / zoom },
      8,
    );
    w.stations.slice(-CROWDS.length).forEach((s) => (s.interchange = true));
    return w;
  }, [gap, height, width, zoom]);
  return <MapCanvas world={world} layers={CROWD_LAYERS} zoom={zoom} width={width} height={height} />;
}

/** Edge indicators: stations past every side and corner of a small view, from an empty timer to a full one. */
function EdgeStrip() {
  const [width, height] = [640, 280];
  const world = useMemo(() => {
    const W = width * 3;
    const H = height * 3;
    const out: [District, number, number, number][] = [
      ['res', W / 2 + 40, 60, 0.1],
      ['off', W - 60, 80, 0.3],
      ['ret', W - 40, H / 2, 0.5],
      ['hos', W - 80, H - 60, 0.7],
      ['uni', W / 2 - 60, H - 40, 0.85],
      ['sta', 40, H - 90, 1],
      ['prk', 50, H / 2 + 30, 0.6],
      ['air', 90, 50, 0.95],
      ['hbr', W / 2 + 120, H / 2 + 40, 0.9], // in view: no indicator
    ];
    return crowdWorld(out, { w: W, h: H });
  }, [height, width]);
  return (
    <MapCanvas
      world={world}
      layers={EDGE_LAYERS}
      screen={EDGE_SCREEN}
      zoom={1}
      width={width}
      height={height}
    />
  );
}

function Crowding() {
  return (
    <Section id="crowding" title="Crowding">
      <p className="text-sm text-text-2">
        Timers at 25, 50, 80 and 100 % on a plain station, a landmark and an interchange, at zoom 0.35, 1 and
        3. Then stations past each edge of a small view: each gets an indicator that grows with its timer.
      </p>
      {[0.35, 1, 3].map((zoom) => (
        <div key={zoom} className="grid gap-1 overflow-x-auto">
          <code className="text-xs text-text-3">zoom {zoom}</code>
          <CrowdStrip zoom={zoom} />
        </div>
      ))}
      <EdgeStrip />
    </Section>
  );
}

const MAP_LAYERS = [land, water, lines, stations];
type Stop = [(typeof SYMBOLS)[number], number, number];

/** Seven lines that share one station pair across the fixture city's river: the corridor, both crossing skins,
 * tabs and numerals, with patterns on or off and one line picked. */
function linesWorld(skin: CityConfig['crossingSkin']) {
  const ends = Array.from({ length: LINE_COUNT }, (_, i) => 60 + i * 80);
  return makeWorld({
    city: {
      ...fixtureCity(),
      crossingSkin: skin,
      maxLines: LINE_COUNT,
      start: { lines: LINE_COUNT, locos: LINE_COUNT, cars: 0, crossings: LINE_COUNT, interchanges: 0 },
    },
    stations: [
      ['res', 420, 300],
      ['off', 740, 300],
      ...ends.map((y, i): Stop => [SYMBOLS[i % 3]!, 180, y]),
      ...ends.map((y, i): Stop => [SYMBOLS[(i + 1) % 3]!, 900, y]),
    ],
    lines: ends.map((_, i) => [2 + i, 0, 1, 2 + LINE_COUNT + i]),
  });
}

function Lines() {
  const [patterns, setPatterns] = useState(false);
  const [skin, setSkin] = useState<CityConfig['crossingSkin']>('bridge');
  const [pick, setPick] = useState<'none' | '2'>('none');
  const [zoom, setZoom] = useState<'0.5' | '0.8' | '2'>('0.8');
  const [run, setRun] = useState(0);
  const world = useMemo(() => linesWorld(skin), [skin]);
  return (
    <Section id="lines" title="Lines">
      <p className="text-sm text-text-2">
        The map's own drawing: seven lines sharing one pair of stations across a river, with their tabs. High
        contrast always shows the patterns and drops the glow.
      </p>
      <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
        <Switch label="Patterns" checked={patterns} onChange={setPatterns} className="w-36" />
        <Segmented
          label="Crossings"
          options={[
            { value: 'bridge', label: 'Bridge' },
            { value: 'tunnel', label: 'Tunnel' },
          ]}
          value={skin}
          onChange={setSkin}
        />
        <Segmented
          label="Picked"
          options={[
            { value: 'none', label: 'None' },
            { value: '2', label: 'Line 2' },
          ]}
          value={pick}
          onChange={setPick}
        />
        <Segmented
          label="Zoom"
          options={[
            { value: '0.5', label: '0.5' },
            { value: '0.8', label: '0.8' },
            { value: '2', label: '2' },
          ]}
          value={zoom}
          onChange={setZoom}
        />
        <Button onClick={() => setRun((n) => n + 1)}>Replay draw-in</Button>
      </div>
      <div className="overflow-x-auto">
        <MapCanvas
          key={run} // a new renderer, so the lines draw in again
          world={world}
          layers={MAP_LAYERS}
          zoom={Number(zoom)}
          width={800}
          height={480}
          view={{ patterns, line: pick === 'none' ? null : world.lines[1]!.id }}
        />
      </div>
    </Section>
  );
}

function Patterns() {
  return (
    <Section id="patterns" title="Line patterns">
      <div className="grid gap-2">
        {LINE_PATTERNS.map((_, i) => (
          <div key={i} className="flex items-center gap-4 text-xs text-text-2">
            <span className="w-20">
              {i + 1} {LINE_NAMES[i]}
            </span>
            <LineSwatch slot={i} className="h-6 w-50 max-w-full" />
            <LineSwatch slot={i} length={SWATCH} className="h-2.5 w-9" />
          </div>
        ))}
      </div>
    </Section>
  );
}

const SECTIONS = [
  ['colours', 'Colours'],
  ['type', 'Type'],
  ['shape', 'Shape'],
  ['motion', 'Motion'],
  ['buttons', 'Buttons'],
  ['form-controls', 'Forms'],
  ['overlays', 'Tooltips'],
  ['dialogs', 'Dialogs'],
  ['cards', 'Cards'],
  ['symbols', 'Symbols'],
  ['stations', 'Stations'],
  ['crowding', 'Crowding'],
  ['lines', 'Lines'],
  ['patterns', 'Patterns'],
] as const;

type Theme = 'dusk' | 'daylight' | 'contrast';

/** Theme and reduced-motion controls; they set the same attributes on <html> the app uses. */
function Controls() {
  const root = document.documentElement;
  const [theme, setTheme] = useState<Theme>(() => (root.dataset.theme as Theme | undefined) ?? 'dusk');
  const [still, setStill] = useState(() => root.dataset.motion === 'reduce');
  useEffect(() => void (root.dataset.theme = theme), [root, theme]);
  useEffect(() => {
    if (still) root.dataset.motion = 'reduce';
    else delete root.dataset.motion;
  }, [root, still]);
  return (
    <header className="sticky top-0 z-10 grid gap-3 border-b border-hairline bg-land/95 py-3">
      <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
        <h1 className="font-display text-2xl font-bold">Gallery</h1>
        <Segmented
          label="Theme"
          options={[
            { value: 'dusk', label: 'Dusk' },
            { value: 'daylight', label: 'Daylight' },
            { value: 'contrast', label: 'High contrast' },
          ]}
          value={theme}
          onChange={setTheme}
        />
        <Switch label="Reduced motion" checked={still} onChange={setStill} className="w-48" />
      </div>
      <nav aria-label="Sections" className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-text-2">
        {SECTIONS.map(([id, name]) => (
          <a key={id} href={`#${id}`} className="hover:text-text-1">
            {name}
          </a>
        ))}
      </nav>
    </header>
  );
}

export default function DevGallery() {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-4xl gap-12 px-6 pb-24 [&_section]:scroll-mt-32">
        <Controls />
        <Colours />
        <Typography />
        <Shape />
        <Motion />
        <Buttons />
        <FormControls />
        <Overlays />
        <Dialogs />
        <Cards />
        <Glyphs />
        <Stations />
        <Crowding />
        <Lines />
        <Patterns />
      </div>
    </div>
  );
}
