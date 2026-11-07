// City Select (UI-013, design spec §9C): a card per city with its map at week 5 (render/preview.ts), how hard it
// is, the best score and, for a locked city, what opens it. Click or the arrow keys pick a card; Start or Enter on a
// card begins the game in the mode picked: Classic, Endless (MODE-003) or Zen (MODE-002), with or without Living City
// (Commute Tides, TIDES-002), on unless switched off. Zen keeps no score, so its cards show none.
import { useEffect, useRef, useState } from 'react';
import { reducedMotion, useNav } from '@/app/nav';
import { useShortcuts } from '@/app/shortcuts';
import { CITIES } from '@/content/cities';
import { bestKey, get as getRecords } from '@/persist/records';
import { useSettings } from '@/persist/settings';
import { createPreview, type Preview } from '@/render/preview';
import { qualityFor } from '@/render/quality';
import type { ModeId } from '@/sim/modes';
import type { CityConfig } from '@/sim/types';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { cx } from '@/ui/cx';
import { Select } from '@/ui/Select';
import { Switch } from '@/ui/Switch';
import { GameCanvas } from './Game/GameCanvas';

const LEVELS = ['Easy', 'Medium', 'Hard'] as const;

/** 1–3 from the city's rate multiplier: 1 → 1, 1.1 → 2, 1.2 and up → 3 (product spec §9's stars). */
export const levelOf = (city: CityConfig): 1 | 2 | 3 =>
  Math.min(3, Math.max(1, Math.round(((city.difficulty ?? 1) - 1) * 10) + 1)) as 1 | 2 | 3;

/** What opens a locked city, in the player's words; null when it is open. */
export function lockedBecause(city: CityConfig, unlocked: readonly string[]): string | null {
  const u = city.unlock;
  if (!u || unlocked.includes(city.id)) return null;
  return u.kind === 'deliver'
    ? `Deliver ${u.n.toLocaleString()} in one game`
    : `Last ${u.weeks} weeks in one game`;
}

/** Three bars, filled up to the level. */
function Level({ level }: { level: 1 | 2 | 3 }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <svg aria-hidden viewBox="0 0 14 12" className="h-3 w-3.5" fill="currentColor">
        {[0, 1, 2].map((i) => (
          <rect
            key={i}
            x={i * 5}
            y={8 - i * 4}
            width={4}
            height={4 + i * 4}
            rx={1}
            opacity={i < level ? 1 : 0.3}
          />
        ))}
      </svg>
      {LEVELS[level - 1]}
    </span>
  );
}

export function CityPreview({ city, playing }: { city: CityConfig; playing: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = useRef({ w: 1, h: 1, scale: 1 }); // GameCanvas reports its size before the effect below runs
  const preview = useRef<Preview>(null);
  const qualityCap = useSettings((s) => qualityFor(s.quality).cap);
  useEffect(() => {
    const p = createPreview(canvas.current!, city);
    p.resize(size.current.w, size.current.h, size.current.scale);
    preview.current = p;
    return () => {
      p.dispose();
      preview.current = null;
    };
  }, [city]);
  useEffect(() => preview.current?.play(playing && !reducedMotion()), [playing]);
  return (
    <div aria-hidden className="aspect-[8/5] overflow-hidden rounded-md border border-hairline">
      <GameCanvas
        qualityCap={qualityCap}
        onReady={(c) => (canvas.current = c)}
        onResize={(w, h, scale) => {
          size.current = { w, h, scale };
          preview.current?.resize(w, h, scale);
        }}
      />
    </div>
  );
}

export function CitySelect() {
  const { navigate, back } = useNav();
  const cities = Object.values(CITIES);
  const [records] = useState(getRecords);
  const lock = (c: CityConfig) => lockedBecause(c, records.unlocked);
  const [picked, setPicked] = useState(() => cities.find((c) => !lock(c))!.id);
  const [hovered, setHovered] = useState<string | null>(null);
  const [mode, setMode] = useState<ModeId>('classic');
  const [tides, setTides] = useState(true);
  const list = useRef<HTMLUListElement>(null);
  const city = CITIES[picked]!;
  const start = (c: CityConfig) =>
    !lock(c) && navigate('game', { city: c.id, mode, ...(!tides && { tides: 0 }) });

  const move = (d: 1 | -1) => {
    const cards = [...(list.current?.querySelectorAll('button') ?? [])];
    const i = cards.indexOf(document.activeElement as HTMLButtonElement);
    cards[i < 0 ? 0 : (i + d + cards.length) % cards.length]?.focus();
  };
  const step = (e: KeyboardEvent) => move(e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1);
  useShortcuts({ moveInMenu: step, moveInCards: step });

  return (
    <div className="grid h-full grid-rows-[auto_1fr_auto] gap-6 p-6 md:p-12 short:gap-3 short:px-6 short:py-3">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="grid justify-items-start gap-2 short:flex short:items-center short:gap-3">
          <Button variant="ghost" size="sm" onClick={back}>
            Back
          </Button>
          <h1 className="font-display text-2xl font-bold md:text-3xl short:text-2xl">Choose a city</h1>
        </div>
        <div className="grid w-44 gap-2 short:flex short:w-auto short:items-end short:gap-4">
          <Select label="Mode" value={mode} onChange={(e) => setMode(e.currentTarget.value as ModeId)}>
            <option value="classic">Classic</option>
            <option value="endless">Endless</option>
            <option value="zen">Zen</option>
          </Select>
          <Switch
            label="Living City"
            checked={tides}
            onChange={setTides}
            title="Rush hours move the crowds around"
          />
        </div>
      </header>
      <ul
        ref={list}
        aria-label="Cities"
        className="-m-1 grid content-start gap-4 overflow-y-auto p-1 md:grid-cols-2 lg:grid-cols-4"
      >
        {cities.map((c) => {
          const why = lock(c);
          const best = records.best[bestKey(c.id, mode)];
          return (
            <li key={c.id} className="grid">
              <Card
                selected={c.id === picked}
                locked={why}
                autoFocus={c.id === picked}
                // Focus picks: the arrow keys move focus, and a click focuses (except in Safari, hence onClick).
                onFocus={() => !why && setPicked(c.id)}
                onClick={() => setPicked(c.id)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  start(c);
                }}
                onPointerEnter={(e) => e.pointerType !== 'touch' && setHovered(c.id)}
                onPointerLeave={() => setHovered(null)}
                // The text takes the spare height, so the bottom rows line up across cards. A short view (a phone
                // on its side, or 200 % zoom) puts the map beside the text, so a whole card fits (A11Y-005).
                className={cx(
                  'short:grid-cols-[9rem_1fr] short:grid-rows-none short:items-start',
                  why ? 'grid-rows-[auto_auto_1fr] short:*:first:col-span-2' : 'grid-rows-[auto_1fr]',
                )}
              >
                <CityPreview city={c} playing={hovered === c.id} />
                <span className="flex flex-col gap-1">
                  <span className="font-display text-xl font-bold">{c.name}</span>
                  {c.tagline && <span className="text-sm text-text-2">{c.tagline}</span>}
                  <span className="mt-auto flex justify-between gap-3 pt-2 text-sm text-text-2">
                    <Level level={levelOf(c)} />
                    {mode !== 'zen' && (
                      <span className="tabular-nums">
                        {best === undefined ? 'No score yet' : `Best ${best.toLocaleString()}`}
                      </span>
                    )}
                  </span>
                </span>
              </Card>
            </li>
          );
        })}
      </ul>
      <footer className="flex justify-end">
        <Button variant="primary" size="lg" onClick={() => start(city)}>
          Start {city.name}
        </Button>
      </footer>
    </div>
  );
}
