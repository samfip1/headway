// Post-game analytics (UI-021): sections that open under the game-over panel's stats. Week by week, from the run's
// summary, so Stats can show it for a stored game too; and, while the world is still there, every line and the
// busiest stations.
import type { ReactNode } from 'react';
import { LINE_NAMES } from '@/render/line-styles';
import { trainCapacity } from '@/sim/boarding';
import { DISTRICT_NAMES, stationName } from '@/sim/names';
import type { GameOverSummary, Id, WeekSnapshot, World } from '@/sim/types';
import { AreaChart } from '@/ui/AreaChart';
import { LineSwatch, SWATCH } from '@/ui/LineSwatch';
import { Symbol } from '@/ui/Symbol';

/** How many stations the table lists, busiest first. */
const STATIONS = 10;

/** Each full week: passengers delivered in it, and how many were waiting as it ended. */
export function weekByWeek(weekly: readonly WeekSnapshot[]) {
  return {
    labels: weekly.map((_, i) => `Week ${i + 1}`),
    delivered: weekly.map((w, i) => w.delivered - (weekly[i - 1]?.delivered ?? 0)),
    waiting: weekly.map((w) => w.waiting),
  };
}

const percent = (x: number) => `${Math.round(x * 100)} %`;

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="border-b border-hairline py-2 [&[open]>summary]:mb-2">
      <summary className="cursor-pointer text-sm font-semibold">{title}</summary>
      {children}
    </details>
  );
}

export function WeekByWeek({ summary }: { summary: GameOverSummary }) {
  if (!summary.weekly.length)
    return <p className="text-sm text-text-3">The run ended before its first week was out.</p>;
  const { labels, delivered, waiting } = weekByWeek(summary.weekly);
  return (
    <AreaChart
      title="Passengers delivered each week, and waiting as each week ended"
      xName="Week"
      xLabels={labels}
      series={[
        { label: 'Delivered that week', values: delivered },
        { label: 'Waiting at the end', values: waiting },
      ]}
    />
  );
}

function Lines({ world }: { world: Readonly<World> }) {
  const stats = world.stats.lines;
  const ids = [...new Set([...world.lines.map((l) => l.id), ...Object.keys(stats).map(Number)])];
  const riders = (id: Id) => stats[id]?.riders ?? 0;
  const total = ids.reduce((n, id) => n + riders(id), 0);
  const full = (id: Id) => {
    const trains = world.trains.filter((t) => t.line === id);
    const seats = trains.reduce((n, t) => n + trainCapacity(t), 0);
    return seats ? trains.reduce((n, t) => n + t.riders.length, 0) / seats : null;
  };
  if (!ids.length) return <p className="text-sm text-text-3">No lines built</p>;
  return (
    <table className="w-full text-sm tabular-nums">
      <thead className="text-xs text-text-3">
        <tr>
          <th scope="col" className="py-1 text-left font-normal">
            Line
          </th>
          <th scope="col" className="py-1 text-right font-normal">
            Riders
          </th>
          <th scope="col" className="py-1 text-right font-normal">
            Share
          </th>
          <th scope="col" className="py-1 text-right font-normal">
            Trains full at the end
          </th>
        </tr>
      </thead>
      <tbody>
        {ids
          .sort((a, b) => riders(b) - riders(a))
          .map((id) => {
            const l = world.lines.find((x) => x.id === id);
            const f = l ? full(id) : null;
            return (
              <tr key={id} className="border-t border-hairline">
                <th scope="row" className="py-1 text-left font-normal">
                  <span className="flex items-center gap-2">
                    {l && <LineSwatch slot={l.slot} length={SWATCH} className="h-3 w-7 shrink-0" />}
                    {l ? LINE_NAMES[l.slot] : 'A removed line'}
                  </span>
                </th>
                <td className="py-1 text-right">{riders(id).toLocaleString()}</td>
                <td className="py-1 text-right">{total ? percent(riders(id) / total) : '–'}</td>
                <td className="py-1 text-right">{f === null ? '–' : percent(f)}</td>
              </tr>
            );
          })}
      </tbody>
    </table>
  );
}

function Stations({ world }: { world: Readonly<World> }) {
  const stat = (id: Id) => world.stats.stations[id];
  const busy = (id: Id) => (stat(id)?.delivered ?? 0) + (stat(id)?.spawned ?? 0);
  const top = [...world.stations].sort((a, b) => busy(b.id) - busy(a.id)).slice(0, STATIONS);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm tabular-nums">
        {world.stations.length > STATIONS && (
          <caption className="pb-1 text-left text-xs text-text-3">{`The ${STATIONS} busiest of ${world.stations.length}`}</caption>
        )}
        <thead className="text-xs text-text-3">
          <tr>
            <th scope="col" className="py-1 text-left font-normal">
              Station
            </th>
            <th scope="col" className="py-1 text-right font-normal">
              From here
            </th>
            <th scope="col" className="py-1 text-right font-normal">
              To here
            </th>
            <th scope="col" className="py-1 text-right font-normal">
              Most waiting
            </th>
            <th scope="col" className="py-1 text-right font-normal">
              Over capacity
            </th>
          </tr>
        </thead>
        <tbody>
          {top.map((s) => {
            const st = stat(s.id);
            const over = Math.round(st?.crowdSeconds ?? 0);
            return (
              <tr key={s.id} className="border-t border-hairline">
                <th scope="row" className="py-1 text-left font-normal">
                  <span className="flex items-center gap-2 whitespace-nowrap">
                    <Symbol kind={s.symbol} size={14} label={DISTRICT_NAMES[s.symbol]} />
                    {stationName(world.seed, s)}
                  </span>
                </th>
                <td className="py-1 text-right">{(st?.spawned ?? 0).toLocaleString()}</td>
                <td className="py-1 text-right">{(st?.delivered ?? 0).toLocaleString()}</td>
                <td className="py-1 text-right">{st?.peakWaiting ?? 0}</td>
                <td className="py-1 text-right">{over ? `${over} s` : '–'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The game-over panel's sections, all closed until opened. */
export function Analytics({ world }: { world: Readonly<World> }) {
  return (
    <div className="grid text-left">
      <Section title="Week by week">
        <WeekByWeek summary={world.over!} />
      </Section>
      <Section title="Lines">
        <Lines world={world} />
      </Section>
      <Section title="Stations">
        <Stations world={world} />
      </Section>
    </div>
  );
}
