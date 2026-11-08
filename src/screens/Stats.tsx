// Stats (UI-017, design spec §2.3): lifetime totals in one card, then a card per city with its best score in each
// mode, all read from the records (PERSIST-004). Before the first finished game there is nothing to show, so the
// screen shows an unbuilt line and the way to City Select instead. Recent games come from the replays store, each
// with its week-by-week chart (UI-021).
import { useEffect, useState } from 'react';
import { useNav } from '@/app/nav';
import { CITIES } from '@/content/cities';
import { bestKey, get as getRecords } from '@/persist/records';
import { replays } from '@/persist/replays';
import { cityOf, type ReplayFile } from '@/features/replay/format';
import { maps } from '@/persist/maps';
import { TICKS_PER_WEEK } from '@/sim/clock';
import { MODES, type ModeId } from '@/sim/modes';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Stat } from '@/ui/Stat';
import { Symbol } from '@/ui/Symbol';
import { lockedBecause } from './CitySelect';
import { formatDuration } from './GameOver';
import { Section, WeekByWeek } from './GameOver/Analytics';

const MODE_NAMES: Record<ModeId, string> = {
  classic: 'Classic',
  custom: 'Custom',
  endless: 'Endless',
  zen: 'Zen',
};
/** The modes a city has a best score in: all but Zen, a sandbox (MODE-002), and Custom, which is for maps (MODE-004). */
const SCORED = (Object.keys(MODES) as ModeId[]).filter((m) => m !== 'zen' && m !== 'custom');
/** How many of the newest stored games Recent games shows (UI-021). */
const RECENT = 4;
const DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long' });

export function Stats() {
  const { navigate, back } = useNav();
  const [records] = useState(getRecords);
  const [recent, setRecent] = useState<ReplayFile[]>([]);
  // The player's maps with a best score, for "Custom maps" (MODE-004). A deleted map's score goes with it.
  const [custom, setCustom] = useState<{ id: string; name: string; best: number }[]>([]);
  useEffect(() => {
    let live = true;
    void maps
      .list()
      .then((all) => {
        const scored = all.flatMap(({ config: { id, name } }) => {
          const best = records.best[bestKey(id, 'custom')];
          return best === undefined ? [] : { id, name, best };
        });
        if (live) setCustom(scored);
      })
      .catch(() => {});
    void replays
      .list()
      .then((all) => live && setRecent(all.slice(0, RECENT).map((e) => e.value.replay)))
      .catch(() => {}); // no storage: no recent games, the rest still shows
    return () => void (live = false);
  }, [records]);

  return (
    <div className="grid h-full grid-rows-[auto_1fr] gap-6 p-6 md:p-12 short:gap-3 short:px-6 short:py-3">
      <header className="grid justify-items-start gap-2 short:flex short:items-center short:gap-3">
        <Button variant="ghost" size="sm" onClick={back}>
          Back
        </Button>
        <h1 className="font-display text-2xl font-bold md:text-3xl short:text-2xl">Stats</h1>
      </header>
      {records.played === 0 ? (
        <div className="grid content-start justify-items-center pt-[10vh] short:pt-0">
          <Card className="w-full max-w-md justify-items-center gap-4 py-10 text-center">
            <span aria-hidden className="flex items-center gap-2 text-text-2">
              <Symbol
                kind="res"
                size={28}
                fill="none"
                stroke="currentColor"
                strokeWidth={2.5}
                overflow="visible"
              />
              <span className="w-16 border-t-[3px] border-dashed border-text-3" />
              <Symbol
                kind="ret"
                size={28}
                fill="none"
                stroke="currentColor"
                strokeWidth={2.5}
                overflow="visible"
              />
            </span>
            <h2 className="font-display text-xl font-bold">No games yet</h2>
            <p className="text-sm text-text-2">Play your first city to see stats here.</p>
            <Button variant="primary" autoFocus onClick={() => navigate('citySelect')}>
              Choose a city
            </Button>
          </Card>
        </div>
      ) : (
        <div
          // A list that scrolls is a tab stop, so the keyboard can scroll it: nothing in it takes focus (Safari, D-99).
          // ponytail: checked once on mount, like Dialog; watch the size if a rotated phone ever needs it
          ref={(el) => void (el && el.scrollHeight > el.clientHeight && (el.tabIndex = 0))}
          className="-m-1 grid content-start gap-6 overflow-y-auto p-1"
        >
          <Card className="grid-cols-1 divide-hairline max-sm:divide-y sm:grid-cols-3 sm:divide-x">
            <Stat
              label="Games played"
              value={records.played.toLocaleString()}
              className="py-2 sm:px-4 sm:first:pl-0"
            />
            <Stat
              label="Passengers delivered"
              value={records.delivered.toLocaleString()}
              className="py-2 sm:px-4"
            />
            <Stat
              label="Longest run"
              value={formatDuration(Math.round(records.longestWeeks * TICKS_PER_WEEK))}
              className="py-2 sm:px-4"
            />
          </Card>
          <section aria-labelledby="best" className="grid gap-3">
            <h2 id="best" className="text-micro text-text-3 uppercase">
              Best scores
            </h2>
            <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              {Object.values(CITIES).map((c) => (
                <li key={c.id} className="grid">
                  <Card locked={lockedBecause(c, records.unlocked)} className="content-start">
                    <h3 className="font-display text-xl font-bold">{c.name}</h3>
                    <dl className="grid gap-1 text-sm">
                      {SCORED.map((m) => {
                        const best = records.best[bestKey(c.id, m)];
                        return (
                          <div key={m} className="flex justify-between gap-3">
                            <dt className="text-text-2">{MODE_NAMES[m]}</dt>
                            <dd className="tabular-nums">
                              {best === undefined ? (
                                <span className="text-text-3">No score yet</span>
                              ) : (
                                best.toLocaleString()
                              )}
                            </dd>
                          </div>
                        );
                      })}
                    </dl>
                  </Card>
                </li>
              ))}
              {custom.length > 0 && (
                <li className="grid">
                  <Card className="content-start">
                    <h3 className="font-display text-xl font-bold">Custom maps</h3>
                    <dl className="grid gap-1 text-sm">
                      {custom.map((m) => (
                        <div key={m.id} className="flex justify-between gap-3">
                          <dt className="truncate text-text-2">{m.name}</dt>
                          <dd className="tabular-nums">{m.best.toLocaleString()}</dd>
                        </div>
                      ))}
                    </dl>
                  </Card>
                </li>
              )}
            </ul>
          </section>
          {recent.length > 0 && (
            <section aria-labelledby="recent" className="grid gap-3">
              <h2 id="recent" className="text-micro text-text-3 uppercase">
                Recent games
              </h2>
              <ul className="grid gap-4 md:grid-cols-2">
                {recent.map((r) => (
                  <li key={r.createdAt} className="grid">
                    <Card className="content-start gap-2">
                      <h3 className="flex items-baseline justify-between gap-3">
                        <span className="font-display text-xl font-bold">{cityOf(r).name}</span>
                        <span className="text-sm text-text-2">{DAY.format(r.createdAt)}</span>
                      </h3>
                      <p className="text-sm text-text-2 tabular-nums">
                        {`${r.summary.score.toLocaleString()} delivered in ${formatDuration(r.summary.ticks)}`}
                      </p>
                      <Section title="Week by week">
                        <WeekByWeek summary={r.summary} />
                      </Section>
                    </Card>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
