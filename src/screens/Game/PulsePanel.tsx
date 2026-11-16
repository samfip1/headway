// Metro Pulse's controls (PULSE-005, product spec F1, design spec §9): P or the HUD button shows Pulse, and its panel
// beside the map holds the legend, the layer switches and the stations and lines that rank highest. Layers open
// week by week (waiting from week 1, line load from week 3, heat and flows from week 5; Zen has them all), and a
// one-time hint introduces each. Pulse is a view: nothing here pauses the game or touches the world.
// The panel isn't a modal sheet: the game keeps running, and the map has to stay in sight and in reach (D-110).
import { Children, type ReactNode, useEffect, useId, useReducer, useState } from 'react';
import { useGame, useHud } from '@/app/GameContext';
import { PULSE_UNLOCK_WEEK } from '@/content/balance';
import { HeatLegend } from '@/features/pulse/HeatLegend';
import { hintSeen, markHintsSeen, useHints } from '@/persist/hints';
import { useSettings } from '@/persist/settings';
import { bboxOf, type Box } from '@/render/camera';
import { LINE_NAMES } from '@/render/line-styles';
import type { View } from '@/render/renderer';
import { DISTRICT_NAMES, stationName } from '@/sim/names';
import type { ModeRules, Vec } from '@/sim/types';
import { Button } from '@/ui/Button';
import { cx } from '@/ui/cx';
import { LineSwatch, SWATCH } from '@/ui/LineSwatch';
import { Switch } from '@/ui/Switch';
import { Symbol } from '@/ui/Symbol';
import { Island } from './HUD/Islands';

export const PULSE_ID = 'hud-pulse';
/** How often the open panel's lists catch up with the sampler, ms. */
const LIST_MS = 500;

/** What the player has switched on. It lasts for the session, across runs, and is never saved. */
export interface PulseSwitches {
  on: boolean;
  /** null until the player sets it: the theme decides (High Contrast keeps the heat hidden until asked). */
  heat: boolean | null;
  load: boolean;
  flows: boolean;
}
let session: PulseSwitches = { on: false, heat: null, load: true, flows: true };

export function usePulseSwitches(): [PulseSwitches, (change: Partial<PulseSwitches>) => void] {
  const [s, set] = useState(session);
  return [s, (change) => set((session = { ...session, ...change }))];
}

type Layer = keyof typeof PULSE_UNLOCK_WEEK;
/** Whether a layer has opened by this week. Zen gives everything from the start, Pulse included. */
const opens = (layer: Layer, week: number, rules: Pick<ModeRules, 'unlimited'>) =>
  rules.unlimited || week >= PULSE_UNLOCK_WEEK[layer];

const pct = (x: number) => `${Math.round(Math.min(1, x) * 100)} %`;
const box: Box = { x0: 0, y0: 0, x1: 0, y1: 0 };

interface PanelProps {
  switches: PulseSwitches;
  set: (change: Partial<PulseSwitches>) => void;
  view: View;
  /** Centres the map on a point. */
  onShow: (p: Vec) => void;
  /** Its size where the HUD puts it. */
  className: string;
}

/** Stays mounted while Pulse is off, hidden, so the map always matches the switches and the week. */
export function PulsePanel({ switches: s, set, view, onShow, className }: PanelProps) {
  const game = useGame();
  const week = useHud((h) => h.week);
  const w = game.world;
  const open = {
    load: opens('load', week, w.rules),
    heat: opens('heat', week, w.rules),
    flows: opens('flows', week, w.rules),
  };
  // The map shows what is switched on and open. Written only when one of those changes, so a test that sets the
  // view through the hook keeps what it set.
  useEffect(() => {
    Object.assign(view.pulse, {
      on: s.on,
      heat: open.heat ? s.heat : false,
      load: s.load && open.load,
      flows: s.flows && open.flows,
    });
  }, [view, s, open.load, open.heat, open.flows]);

  // The lists follow the sampler, which measures twice a game second
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!s.on) return;
    const id = setInterval(refresh, LIST_MS);
    return () => clearInterval(id);
  }, [s.on]);
  useSettings((x) => x.theme); // the heat's default follows the theme
  const heatByTheme = () =>
    getComputedStyle(document.documentElement).getPropertyValue('--heat-shown').trim() !== '0';

  const { sampler } = view.pulse;
  const stations = [...sampler.stressed].flatMap((id) => w.stations.find((x) => x.id === id) ?? []);
  const lines = (ids: readonly number[]) => ids.flatMap((id) => w.lines.find((l) => l.id === id) ?? []);
  const quiet = w.lines.filter((l) => sampler.underused[l.slot]);
  const busy = lines([...sampler.overloaded]).filter(
    (l) => !sampler.underused[l.slot] && sampler.load[l.slot]! > 0,
  );

  const centreOnLine = (stops: readonly number[]) => {
    const b = bboxOf(
      stops.flatMap((id) => w.stations.find((x) => x.id === id) ?? []),
      box,
    );
    if (b) onShow({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 });
  };
  const lineRows = (title: string, list: typeof w.lines) =>
    list.length > 0 && (
      <Part title={title}>
        {list.map((l) => (
          <Row key={l.id} onClick={() => centreOnLine(l.stops)}>
            <LineSwatch slot={l.slot} length={SWATCH} className="h-2.5 w-7 shrink-0" />
            <span className="min-w-0 flex-1 truncate">
              Line {l.slot + 1}, {LINE_NAMES[l.slot]}
            </span>
            <span className="text-text-2 tabular-nums">{pct(sampler.load[l.slot]!)} full</span>
          </Row>
        ))}
      </Part>
    );

  return (
    <Island
      id={PULSE_ID}
      hidden={!s.on}
      role="region"
      aria-labelledby={`${PULSE_ID}-title`}
      dense
      className={cx('overflow-y-auto text-sm', className)}
    >
      <div className="grid gap-4 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 id={`${PULSE_ID}-title`} className="font-display text-lg font-bold">
            Pulse
          </h2>
          <Button variant="ghost" size="sm" onClick={() => set({ on: false })}>
            Close
          </Button>
        </div>
        <p className="text-xs text-text-2">
          Over each station: how many are waiting, and an arc that fills as their wait nears a minute. Rings 1
          to 3 mark the stations under most pressure.
        </p>
        <div className="grid gap-3">
          <Switch
            label="Line load"
            hint={
              open.load ? 'Fuller lines draw wider. Quiet ones fade.' : `From week ${PULSE_UNLOCK_WEEK.load}`
            }
            checked={open.load && s.load}
            disabled={!open.load}
            onChange={(load) => set({ load })}
          />
          <Switch
            label="Heat"
            hint={open.heat ? 'Where new passengers appear.' : `From week ${PULSE_UNLOCK_WEEK.heat}`}
            checked={open.heat && (s.heat ?? heatByTheme())}
            disabled={!open.heat}
            onChange={(heat) => set({ heat })}
          />
          {open.heat && <HeatLegend />}
          <Switch
            label="Flows"
            hint={
              open.flows
                ? 'The five busiest journeys, along their routes.'
                : `From week ${PULSE_UNLOCK_WEEK.flows}`
            }
            checked={open.flows && s.flows}
            disabled={!open.flows}
            onChange={(flows) => set({ flows })}
          />
        </div>
        <Part title="Under pressure" empty="No station is filling up.">
          {stations.map((st, i) => (
            <Row key={st.id} onClick={() => onShow(st.pos)}>
              <span className="w-3 text-text-2 tabular-nums">{i + 1}</span>
              <Symbol kind={st.symbol} size={14} label={DISTRICT_NAMES[st.symbol]} />
              <span className="min-w-0 flex-1 truncate">{stationName(w.seed, st)}</span>
              <span className="text-text-2 tabular-nums">{st.waiting.length} waiting</span>
            </Row>
          ))}
        </Part>
        {open.load && lineRows('Busiest lines', busy)}
        {open.load && lineRows('Quiet lines', quiet)}
      </div>
    </Island>
  );
}

/** A titled list, or `empty` when there's nothing in it. */
function Part({ title, empty, children }: { title: string; empty?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid gap-0.5">
      <h3 id={id} className="text-micro text-text-3 uppercase">
        {title}
      </h3>
      {Children.count(children) ? (
        <ul className="grid">{children}</ul>
      ) : (
        <p className="text-text-2">{empty}</p>
      )}
    </section>
  );
}

/** A list row that centres the map on what it names. */
function Row({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className={cx(
          '-mx-1.5 flex w-[calc(100%+0.75rem)] cursor-pointer items-center gap-2 rounded-sm px-1.5 py-1 text-left',
          'outline-offset-1 hover:bg-surface-3 focus-visible:outline-2 focus-visible:outline-accent-strong',
          'pointer-coarse:min-h-11',
        )}
      >
        {children}
      </button>
    </li>
  );
}

const HINTS = [
  {
    id: 'pulse',
    layer: null,
    text: (
      <>
        Pulse shows where the network is struggling. Try it with{' '}
        <span className="pointer-coarse:hidden">P or </span>the Pulse button.
      </>
    ),
  },
  { id: 'pulse.load', layer: 'load', text: 'Pulse now shows how full each line runs.' },
  {
    id: 'pulse.heat',
    layer: 'heat',
    text: 'Pulse now shows where passengers appear, and the busiest journeys.',
  },
] as const;

/**
 * Introduces Pulse once the first line is down, then each layer as it opens: one hint at a time, each shown once.
 * A player who hasn't met Pulse yet gets the introduction, whatever has opened.
 */
export function PulseHint({ on }: { on: boolean }) {
  const game = useGame();
  const week = useHud((h) => h.week);
  const started = useHud((h) => h.lines.length > 0);
  useHints();
  const rules = game.world.rules;
  const ids = HINTS.filter((h) => !h.layer || opens(h.layer, week, rules)).map((h) => h.id);
  const unseen = HINTS.filter((h) => ids.includes(h.id) && !hintSeen(h.id));
  const hint = !started || !unseen.length ? null : hintSeen('pulse') ? unseen.at(-1)! : HINTS[0];
  const dismiss = () => markHintsSeen(ids);
  // Opening Pulse is as good as reading the hint
  useEffect(() => {
    if (on && hint) dismiss();
  });
  if (on || !hint) return null;
  return (
    <Island role="status" className="flex max-w-72 items-start gap-3 text-sm">
      <p className="py-1">{hint.text}</p>
      <Button size="sm" variant="secondary" onClick={dismiss}>
        OK
      </Button>
    </Island>
  );
}
