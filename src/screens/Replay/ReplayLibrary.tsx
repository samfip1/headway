// The replay library (REPLAY-006, design spec §2.3): a card per stored replay, newest first, with its city, when it
// was played, the score and how long it lasted. A card stars, exports or deletes its replay; Import adds a `.headway`
// file. Watch opens it in the replay viewer (REPLAY-004).
import { useEffect, useRef, useState } from 'react';
import { useNav } from '@/app/nav';
import { cityOf, downloadReplay, EXTENSION } from '@/features/replay/format';
import { replays as store, type StoredReplay } from '@/persist/replays';
import type { Entry } from '@/persist/types';
import { Button, IconButton } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Dialog } from '@/ui/Dialog';
import { formatDuration } from '../GameOver';

const when = (ms: number) =>
  new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function ReplayLibrary() {
  const { back, navigate } = useNav();
  const [replays, setReplays] = useState<Entry<StoredReplay>[] | null>(null); // null while loading
  const [said, setSaid] = useState('');
  const [doomed, setDoomed] = useState<Entry<StoredReplay> | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const refresh = () => store.list().then(setReplays);
  useEffect(() => void refresh(), []);

  const onImport = async (f: File | undefined) => {
    if (!f) return;
    const r = await store.import(f);
    setSaid(r.ok ? `Added ${f.name}` : `${f.name} isn't a replay: ${r.errors.join('; ')}.`);
    await refresh();
  };
  const star = async ({ key, value }: Entry<StoredReplay>) => {
    await store.star(key, value, !value.starred);
    await refresh();
  };
  const remove = async () => {
    if (doomed) await store.delete(doomed.key);
    setDoomed(null);
    await refresh();
  };

  return (
    <div className="grid h-full grid-rows-[auto_1fr] gap-6 p-6 md:p-12 short:gap-3 short:px-6 short:py-3">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid justify-items-start gap-2 short:flex short:items-center short:gap-3">
          <Button variant="ghost" size="sm" onClick={back}>
            Back
          </Button>
          <h1 className="font-display text-2xl font-bold md:text-3xl short:text-2xl">Replays</h1>
        </div>
        <Button onClick={() => file.current?.click()}>Import</Button>
        <input
          ref={file}
          type="file"
          accept={`${EXTENSION},application/json`}
          hidden
          onChange={(e) => {
            void onImport(e.target.files?.[0]);
            e.target.value = ''; // the same file again is a new pick
          }}
        />
        <p role="status" className="w-full text-sm text-text-2 empty:hidden">
          {said}
        </p>
      </header>
      {replays?.length === 0 ? (
        <div className="grid content-start justify-items-center pt-[10vh] short:pt-0">
          <Card className="w-full max-w-md justify-items-center gap-2 py-10 text-center">
            <h2 className="font-display text-xl font-bold">No replays yet</h2>
            <p className="text-sm text-text-2">
              Every game you finish is kept here, the last 20 and any you star.
            </p>
          </Card>
        </div>
      ) : (
        <ul
          aria-label="Replays"
          className="-m-1 grid content-start gap-4 overflow-y-auto p-1 md:grid-cols-2 lg:grid-cols-3"
        >
          {replays?.map((e) => {
            const r = e.value.replay;
            const city = cityOf(r).name; // decoded replays name a city of this build, or carry their map
            return (
              <li key={String(e.key)} className="grid">
                <Card className="content-start">
                  <div className="flex items-start justify-between gap-2">
                    <div className="grid min-w-0">
                      <h2 className="truncate font-display text-xl font-bold">{city}</h2>
                      <p className="text-sm text-text-2">{when(r.createdAt)}</p>
                    </div>
                    <IconButton
                      label="Star"
                      size="sm"
                      aria-pressed={e.value.starred}
                      onClick={() => void star(e)}
                    >
                      <StarGlyph filled={e.value.starred} />
                    </IconButton>
                  </div>
                  <dl className="grid grid-cols-2 gap-3">
                    <div>
                      <dt className="text-micro text-text-3 uppercase">Delivered</dt>
                      <dd className="text-lg font-semibold tabular-nums">
                        {r.summary.score.toLocaleString()}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-micro text-text-3 uppercase">Duration</dt>
                      <dd className="text-lg font-semibold tabular-nums">
                        {formatDuration(r.summary.ticks)}
                      </dd>
                    </div>
                  </dl>
                  <div className="flex gap-2 border-t border-hairline pt-3">
                    <Button
                      size="sm"
                      variant="primary"
                      aria-label={`Watch ${city}, ${when(r.createdAt)}`}
                      onClick={() => navigate('replay', { id: e.key as number })}
                    >
                      Watch
                    </Button>
                    <Button
                      size="sm"
                      aria-label={`Export ${city}, ${when(r.createdAt)}`}
                      onClick={() => downloadReplay(r)}
                    >
                      Export
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Delete ${city}, ${when(r.createdAt)}`}
                      onClick={() => setDoomed(e)}
                    >
                      Delete
                    </Button>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      <Dialog
        open={!!doomed}
        onClose={() => setDoomed(null)}
        size="sm"
        title="Delete this replay?"
        description="It can't be brought back unless you exported it."
        footer={
          <>
            <Button onClick={() => setDoomed(null)}>Cancel</Button>
            <Button variant="danger" onClick={() => void remove()}>
              Delete
            </Button>
          </>
        }
      />
    </div>
  );
}

/** Five-point star in the 24-unit glyph box (D-53). */
function StarGlyph({ filled }: { filled: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className={filled ? 'text-accent' : 'text-text-2'}
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={2}
    >
      <path
        strokeLinejoin="round"
        d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"
      />
    </svg>
  );
}
