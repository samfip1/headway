// The map's scenario (CITY-004, product spec F3): everything but its shape, in the inspector when nothing is picked.
// Each control keeps to the range the city format takes (MAP-001), and each change is one edit that undo takes back.
// A difficulty preset fills in demand, the line limit and the starting stock; the preset shown is the one those
// values match, so changing any of them shows Custom.
import type { Dispatch, ReactNode } from 'react';
import {
  MIN_STATION_SPACING,
  SCENARIO_PRESETS,
  STATION_SPACING_RANGE,
  TIDE_STRENGTH_MAX,
} from '@/content/balance';
import { type Action, type Preset, presetOf, type ScenarioSet } from '@/features/editor/state';
import { DIFFICULTY_RANGE, MAX_LINES, MAX_START, spacingOf } from '@/sim/city';
import type { CityConfig } from '@/sim/types';
import { Segmented } from '@/ui/Segmented';
import { Slider } from '@/ui/Slider';
import { Stepper } from '@/ui/Stepper';
import { Switch } from '@/ui/Switch';
import { itemsFor } from '../Game/HUD/Dock';

const PRESETS: { value: Preset; label: string }[] = [
  { value: 'easy', label: 'Easy' },
  { value: 'normal', label: 'Normal' },
  { value: 'hard', label: 'Hard' },
  { value: 'custom', label: 'Custom' },
];

/** The tints a map can take: the cities' own (tokens.css `--city-*`). */
const ACCENTS = [
  { value: 'verrow', name: 'Blue' },
  { value: 'port-calla', name: 'Teal' },
  { value: 'seven-fords', name: 'Moss' },
  { value: 'highmere', name: 'Violet' },
] as const;
const NO_ACCENT = 'none';

const times = (v: number) => `×${Number(v.toFixed(2))}`;

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section aria-label={title} className="grid gap-3">
    <h3 className="text-micro text-text-3 uppercase">{title}</h3>
    {children}
  </section>
);

export function ScenarioPanel({ draft, dispatch }: { draft: CityConfig; dispatch: Dispatch<Action> }) {
  const set = (v: ScenarioSet) => dispatch({ t: 'scenario', set: v });
  const preset = presetOf(draft);
  const strength = draft.tideStrength ?? 1;
  const accent = ACCENTS.find((a) => a.value === draft.accent);
  return (
    <div className="grid gap-5">
      <label className="grid gap-1.5 text-sm">
        Tagline
        <input
          key={draft.tagline} // an undone edit shows
          defaultValue={draft.tagline}
          maxLength={80}
          placeholder="A line about the city"
          onBlur={(e) => set({ tagline: e.currentTarget.value.trim() || undefined })}
          onKeyDown={(e) => {
            if (e.key === 'Escape') e.currentTarget.value = draft.tagline ?? '';
            if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
          }}
          className="h-9 min-w-0 rounded-sm border border-hairline bg-surface-2 px-2 outline-offset-1 placeholder:text-text-3 pointer-coarse:h-11 focus-visible:outline-2 focus-visible:outline-accent-strong"
        />
      </label>

      <Group title="Difficulty">
        <Segmented<Preset>
          label="Preset"
          hideLabel
          options={PRESETS.map((o) => ({ ...o, disabled: o.value === 'custom' && preset !== 'custom' }))}
          value={preset}
          onChange={(p) => p !== 'custom' && set(structuredClone(SCENARIO_PRESETS[p]))}
          className="[&_label]:px-2"
        />
        <Slider
          label="Demand"
          hint="How quickly passengers and new stations come"
          value={draft.difficulty ?? 1}
          min={DIFFICULTY_RANGE.min}
          max={DIFFICULTY_RANGE.max}
          step={0.05}
          format={times}
          onChange={(difficulty) => set({ difficulty })}
        />
        <Stepper
          label="Line limit"
          value={draft.maxLines}
          show={String(draft.maxLines)}
          less="Fewer lines"
          more="More lines"
          min={1}
          max={MAX_LINES}
          onChange={(maxLines) => set({ maxLines })}
        />
      </Group>

      <Group title="Starting stock">
        <Stepper
          label="Lines"
          value={draft.start.lines}
          show={String(draft.start.lines)}
          less="One line fewer"
          more="One line more"
          min={1}
          max={draft.maxLines}
          onChange={(lines) => set({ start: { ...draft.start, lines } })}
        />
        {itemsFor(draft.crossingSkin).map((it) => (
          <Stepper
            key={it.kind}
            label={it.name}
            value={draft.start[it.kind]}
            show={String(draft.start[it.kind])}
            less={`One ${it.one.toLowerCase()} fewer`}
            more={`One ${it.one.toLowerCase()} more`}
            min={0}
            max={MAX_START[it.kind]}
            onChange={(n) => set({ start: { ...draft.start, [it.kind]: n } })}
          />
        ))}
      </Group>

      <Group title="Stations">
        <Slider
          label="Spacing"
          hint="The least distance between two stations"
          value={spacingOf(draft)}
          min={STATION_SPACING_RANGE.min}
          max={STATION_SPACING_RANGE.max}
          step={5}
          onChange={(v) => set({ spacing: v === MIN_STATION_SPACING ? undefined : v })}
        />
        <p className="text-sm text-text-2">
          {draft.stations?.length
            ? `Placed by hand: ${draft.stations.length}, in the order you set.`
            : 'Made as you play. Place a station to set them by hand.'}
        </p>
      </Group>

      <Group title="Look">
        <Segmented<CityConfig['crossingSkin']>
          label="Crossings"
          options={[
            { value: 'bridge', label: 'Bridges' },
            { value: 'tunnel', label: 'Tunnels' },
          ]}
          value={draft.crossingSkin}
          onChange={(crossingSkin) => set({ crossingSkin })}
        />
        <Segmented<string>
          label="Tint"
          hint={accent ? `${accent.name}, on the land` : 'Plain land'}
          options={[
            { value: NO_ACCENT, label: 'None' },
            ...ACCENTS.map((a) => ({
              value: a.value,
              label: (
                <>
                  <span
                    aria-hidden
                    className="size-4 rounded-pill border border-hairline"
                    style={{ background: `var(--city-${a.value})` }}
                  />
                  <span className="sr-only">{a.name}</span>
                </>
              ),
            })),
          ]}
          value={accent?.value ?? NO_ACCENT}
          onChange={(v) => set({ accent: v === NO_ACCENT ? undefined : v })}
          className="[&_label]:px-2"
        />
      </Group>

      <Group title="Rush hours">
        <Switch
          label="Living City"
          hint="Crowds move between homes, offices and shops through the day"
          checked={strength > 0}
          onChange={(on) => set({ tideStrength: on ? undefined : 0 })}
        />
        {strength > 0 && (
          <Slider
            label="Strength"
            value={strength}
            min={0.25}
            max={TIDE_STRENGTH_MAX}
            step={0.25}
            format={times}
            onChange={(v) => set({ tideStrength: v === 1 ? undefined : v })}
          />
        )}
      </Group>
    </div>
  );
}
