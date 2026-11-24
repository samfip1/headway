// The network summary (A11Y-004): the map in words, for a player who can't see it. Every line with its stations in
// order, and every station with how many are waiting, the most crowded first. N or the pause menu opens it, and the
// game waits while it's open, so what it says stays true.
import { useGame } from '@/app/GameContext';
import { LINE_NAMES } from '@/render/line-styles';
import { DISTRICT_NAMES, stationName } from '@/sim/names';
import { capacityOf } from '@/sim/queues';
import { Button } from '@/ui/Button';
import { LineSwatch, SWATCH } from '@/ui/LineSwatch';
import { Sheet } from '@/ui/Sheet';
import { Symbol } from '@/ui/Symbol';

export function NetworkSummary({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { world: w } = useGame();
  const name = (id: number) => {
    const s = w.stations.find((x) => x.id === id);
    return s ? stationName(w.seed, s) : '';
  };
  const lines = [...w.lines].sort((a, b) => a.slot - b.slot);
  const stations = [...w.stations].sort((a, b) => b.crowd - a.crowd || b.waiting.length - a.waiting.length);
  const trains = (id: number) => w.trains.filter((t) => t.line === id).length;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Network summary"
      footer={
        <Button kbd="Esc" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="grid gap-5 text-sm">
        <section className="grid gap-2">
          <h3 className="border-b border-hairline pb-1 font-semibold">Lines</h3>
          {lines.length ? (
            <ul className="grid gap-2">
              {lines.map((l) => (
                <li key={l.id} className="grid gap-0.5">
                  <span className="flex items-center gap-2 font-semibold">
                    <LineSwatch slot={l.slot} length={SWATCH} className="h-3 w-7 shrink-0" />
                    {`Line ${l.slot + 1}, ${LINE_NAMES[l.slot]}${l.loop ? ', a loop' : ''}`}
                    <span className="font-normal text-text-2">
                      {`${trains(l.id)} train${trains(l.id) === 1 ? '' : 's'}`}
                    </span>
                  </span>
                  <span className="text-text-2">{l.stops.map(name).join(', ')}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-text-2">No lines yet.</p>
          )}
        </section>
        <section className="grid gap-2">
          <h3 className="border-b border-hairline pb-1 font-semibold">Stations</h3>
          <table className="w-full tabular-nums">
            <thead className="text-xs text-text-3">
              <tr>
                <th scope="col" className="py-1 text-left font-normal">
                  Station
                </th>
                <th scope="col" className="py-1 text-right font-normal">
                  Waiting
                </th>
                <th scope="col" className="py-1 text-right font-normal">
                  Crowding
                </th>
              </tr>
            </thead>
            <tbody>
              {stations.map((s) => (
                <tr key={s.id} className="border-t border-hairline">
                  <th scope="row" className="py-1 text-left font-normal">
                    <span className="flex items-center gap-2">
                      <Symbol kind={s.symbol} size={14} label={DISTRICT_NAMES[s.symbol]} />
                      {stationName(w.seed, s)}
                    </span>
                  </th>
                  <td className="py-1 text-right">{`${s.waiting.length} of ${capacityOf(s)}`}</td>
                  <td className="py-1 text-right">{s.crowd > 0 ? `${Math.round(s.crowd * 100)} %` : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </Sheet>
  );
}
