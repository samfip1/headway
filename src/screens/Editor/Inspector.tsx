// The City Creator's inspector (CITY-001 to CITY-004, design spec §9): what is picked on the map, and what can be
// done with it. With nothing picked it describes the map, with a Scenario tab for its settings (CITY-004), or, with
// the Station or Water tool, sets what they make.
import { type Dispatch, useState } from 'react';
import { type Action, type Selection, stationProblems, type Tool } from '@/features/editor/state';
import type { Brush } from '@/features/editor/tools/water';
import type { Placement } from '@/sim/city';
import { bbox } from '@/sim/geometry';
import { DISTRICT_NAMES } from '@/sim/names';
import type { CityConfig, Symbol } from '@/sim/types';
import { Button } from '@/ui/Button';
import { cx } from '@/ui/cx';
import { Segmented } from '@/ui/Segmented';
import { Stepper } from '@/ui/Stepper';
import { Island } from '../Game/HUD/Islands';
import { KINDS } from '../Game/ZenPanel';
import { ScenarioPanel } from './ScenarioPanel';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** The most weeks a station can be held back. */
const LAST_WEEK = 99;
/** A brushed river's width, in world units. */
export const RIVER_WIDTH = { min: 20, start: 40, max: 160 };
const WIDTH_STEP = 10;

export const PROBLEM: Record<Placement, string> = {
  edge: 'Too near the edge of the map',
  water: 'In the water',
  close: 'Too close to another station',
};

function Facts({ rows }: { rows: [string, string, boolean?][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {rows.map(([k, v, bad]) => (
        <div key={k} className="contents">
          <dt className="text-text-2">{k}</dt>
          <dd className={cx('text-right tabular-nums', bad && 'text-danger')}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

interface Props {
  draft: CityConfig;
  selection: Selection;
  tool: Tool;
  /** The kind the station tool places. */
  kind: Symbol;
  onKind: (k: Symbol) => void;
  /** How the Water tool draws. */
  brush: Brush;
  onBrush: (b: Brush) => void;
  dispatch: Dispatch<Action>;
  onDelete: () => void;
  className?: string;
}

const Heading = ({ children }: { children: string }) => (
  <h2 className="font-display text-lg font-bold">{children}</h2>
);

export function Inspector(p: Props) {
  const { draft, selection, tool, kind, onKind, brush, onBrush, dispatch, onDelete, className } = p;
  const [view, setView] = useState<'map' | 'scenario'>('map');
  const stations = draft.stations ?? [];
  const problems = stationProblems(
    draft,
    stations.map((s) => s.pos),
  );
  const bad = problems.filter(Boolean).length;
  const del = (
    <Button variant="danger" size="sm" kbd="Del" className="justify-self-start" onClick={onDelete}>
      Delete
    </Button>
  );
  let body;
  if (selection?.kind === 'water') {
    const water = draft.water[selection.index]!;
    const box = bbox(water);
    body = (
      <>
        <Heading>Water</Heading>
        <Facts
          rows={[
            ['Corners', String(water.length)],
            ['Width', `${Math.round(box.maxX - box.minX)}`],
            ['Height', `${Math.round(box.maxY - box.minY)}`],
          ]}
        />
        {(tool === 'select' || tool === 'water') && (
          <p className="text-sm text-text-3">
            Drag a corner to move it, or a dot between two corners to add one. Alt-click a corner to remove
            it, or hold it on a touch screen.
          </p>
        )}
        {del}
      </>
    );
  } else if (selection?.kind === 'stations' && selection.ids.length > 1) {
    const wrong = selection.ids.filter((i) => problems[i]).length;
    body = (
      <>
        <Heading>{plural(selection.ids.length, 'station')}</Heading>
        {wrong > 0 && <p className="text-sm text-danger">{plural(wrong, 'needs', 'need')} moving</p>}
        <p className="text-sm text-text-3">Drag one of them to move them all.</p>
        {del}
      </>
    );
  } else if (selection?.kind === 'stations') {
    const i = selection.ids[0]!;
    const s = stations[i]!;
    const problem = problems[i];
    body = (
      <>
        <Heading>{`${DISTRICT_NAMES[s.symbol]} station`}</Heading>
        {problem && <p className="text-sm text-danger">{PROBLEM[problem]}. Move it before saving.</p>}
        <Segmented<Symbol>
          label="Kind"
          options={KINDS}
          value={s.symbol}
          onChange={(symbol) => dispatch({ t: 'station.set', index: i, symbol })}
          className="[&_label]:px-1"
        />
        <Stepper
          label="Order"
          value={i + 1}
          show={`${i + 1} of ${stations.length}`}
          less="Earlier"
          more="Later"
          min={1}
          max={stations.length}
          onChange={(n) => dispatch({ t: 'station.order', index: i, to: n - 1 })}
        />
        <Stepper
          label="Week"
          value={s.week}
          show={i < 3 ? 'First' : `Week ${s.week}`}
          less="A week sooner"
          more="A week later"
          min={1}
          max={LAST_WEEK}
          disabled={i < 3}
          onChange={(week) => dispatch({ t: 'station.set', index: i, week })}
        />
        <p className="text-sm text-text-3">
          {i < 3
            ? 'The first three stations open the game.'
            : 'It comes after the station before it, and not before its week.'}
        </p>
        {del}
      </>
    );
  } else if (tool === 'station') {
    body = (
      <>
        <Heading>New station</Heading>
        <Segmented<Symbol>
          label="Kind"
          options={KINDS}
          value={kind}
          onChange={onKind}
          className="[&_label]:px-1"
        />
        <p className="text-sm text-text-3">Tap the map to place one. Hold Shift to keep to the grid.</p>
      </>
    );
  } else if (tool === 'water') {
    body = (
      <>
        <Heading>New water</Heading>
        <Segmented<Brush['mode']>
          label="Draw"
          options={[
            { value: 'corners', label: 'Corners' },
            { value: 'river', label: 'River' },
          ]}
          value={brush.mode}
          onChange={(mode) => onBrush({ ...brush, mode })}
        />
        {brush.mode === 'river' && (
          <Stepper
            label="Width"
            value={brush.width / WIDTH_STEP}
            show={String(brush.width)}
            less="Narrower"
            more="Wider"
            min={RIVER_WIDTH.min / WIDTH_STEP}
            max={RIVER_WIDTH.max / WIDTH_STEP}
            onChange={(v) => onBrush({ ...brush, width: v * WIDTH_STEP })}
          />
        )}
        <p className="text-sm text-text-3">
          {brush.mode === 'corners'
            ? 'Tap to add corners. Tap the first one again, or double-click, to finish. Esc drops the shape.'
            : 'Drag along the course of the river. A bend tighter than the river is wide won’t take.'}
        </p>
      </>
    );
  } else {
    body = (
      <>
        <Segmented<typeof view>
          label="Show"
          hideLabel
          options={[
            { value: 'map', label: 'Map' },
            { value: 'scenario', label: 'Scenario' },
          ]}
          value={view}
          onChange={setView}
        />
        {view === 'scenario' ? (
          <ScenarioPanel draft={draft} dispatch={dispatch} />
        ) : (
          <>
            <Facts
              rows={[
                ['Size', `${draft.bounds.w} × ${draft.bounds.h}`],
                ['Water', draft.water.length ? plural(draft.water.length, 'area') : 'None'],
                ['Stations', stations.length ? `${stations.length} placed` : 'Made as you play'],
                ...(bad ? [['To move', plural(bad, 'station'), true] as [string, string, boolean]] : []),
              ]}
            />
            <p className="text-sm text-text-3">Pick a station or water on the map to see it here.</p>
          </>
        )}
      </>
    );
  }
  return (
    <Island
      role="region"
      aria-label="Inspector"
      className={cx(
        'grid max-h-[45dvh] content-start gap-3 overflow-y-auto py-3 md:max-h-[calc(100dvh-8rem)]',
        className,
      )}
    >
      {body}
    </Island>
  );
}
