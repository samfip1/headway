// Daily Dispatch (DAILY-003, design spec §9 "Further screens"): today's challenge and this week's, each with its city,
// what it asks, the best attempt so far, Play and Share; above them the last 14 days as dots, filled for each day the
// daily was played, with the streak. The day and the week are UTC's, as the challenges are (D-121). Where the build
// has a leaderboard (DAILY-004), each card shows its top ten; posts kept from offline go first.
import { useEffect, useId, useState } from 'react';
import { useNav } from '@/app/nav';
import { CITIES } from '@/content/cities';
import { type Challenge, type ChallengeKind, challengeFor } from '@/features/daily/generate';
import { board, flush, myHandle, type Row, SERVER } from '@/features/daily/leaderboard';
import { challengeLink, share } from '@/features/share/result';
import { allRecords, type ChallengeRecord, lastDays, streak } from '@/persist/challenges';
import { Badge } from '@/ui/Badge';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { cssMs, cx } from '@/ui/cx';
import { CityPreview } from '../CitySelect';

const DAY_MS = 86_400_000;
const STRIP_DAYS = 14;
const utc = (d: Date, o: Intl.DateTimeFormatOptions) =>
  d.toLocaleDateString(undefined, { ...o, timeZone: 'UTC' });

const RANGE = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', timeZone: 'UTC' });
/** "Tuesday 8 December" for a day; the week holding it, Monday to Sunday, as the locale writes a range ("7–13 December"). */
function when(kind: ChallengeKind, now: Date): string {
  if (kind === 'daily') return utc(now, { weekday: 'long', day: 'numeric', month: 'long' });
  const monday = new Date(now.getTime() - ((now.getUTCDay() || 7) - 1) * DAY_MS);
  return RANGE.formatRange(monday, new Date(monday.getTime() + 6 * DAY_MS));
}

/** How many places a card's board shows. */
const BOARD_ROWS = 10;

/** A challenge's leaderboard: undefined while it loads, null when the server can't be reached. */
function Board({ kind, at, ready }: { kind: ChallengeKind; at: string; ready: boolean }) {
  const id = useId();
  const [rows, setRows] = useState<{ rows: Row[]; total: number } | null | undefined>();
  useEffect(() => {
    if (!ready) return;
    let live = true;
    void board(kind, at).then((b) => live && setRows(b));
    return () => void (live = false);
  }, [kind, at, ready]);
  const me = myHandle();
  return (
    <section aria-labelledby={id} className="grid gap-2 border-t border-hairline pt-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 id={id} className="text-micro text-text-3 uppercase">
          Leaderboard
        </h3>
        {rows && rows.total > 0 && (
          <span className="text-xs text-text-3 tabular-nums">
            {rows.total === 1 ? '1 player' : `${rows.total.toLocaleString()} players`}
          </span>
        )}
      </div>
      {rows === undefined ? null : rows === null ? (
        <p className="text-sm text-text-2">The leaderboard can't be reached right now.</p>
      ) : rows.rows.length === 0 ? (
        <p className="text-sm text-text-2">No one has posted a score yet.</p>
      ) : (
        <ol aria-labelledby={id} className="grid gap-0.5 text-sm tabular-nums">
          {rows.rows.slice(0, BOARD_ROWS).map((r) => (
            <li
              key={r.handle}
              className={cx(
                // On a phone the label goes under the handle, so the handle isn't cut short
                'grid grid-cols-[2ch_1fr] gap-x-2 sm:grid-cols-[2ch_1fr_auto]',
                r.handle === me ? 'font-bold' : 'text-text-2',
              )}
            >
              <span className="text-right">{r.rank}</span>
              <span className="truncate">
                {r.handle}
                {r.handle === me && <span className="font-normal text-text-3"> (you)</span>}
              </span>
              <span className="max-sm:col-start-2">{r.label}</span>
            </li>
          ))}
        </ol>
      )}
      <p className="text-xs text-text-3">{`Your runs are posted as ${me}, from the end screen.`}</p>
    </section>
  );
}

interface CardProps {
  kind: ChallengeKind;
  challenge: Challenge & { key: string };
  now: Date;
  record: ChallengeRecord | undefined;
  loaded: boolean;
  /** Posts kept from offline have been sent: the boards can load. */
  sent: boolean;
}

function ChallengeCard({ kind, challenge: c, now, record, loaded, sent }: CardProps) {
  const { navigate } = useNav();
  const id = useId();
  const city = CITIES[c.cityId]!;
  const [said, setSaid] = useState<{ text: string } | null>(null);
  useEffect(() => {
    const t = said && setTimeout(() => setSaid(null), cssMs('--hold-notice'));
    return () => clearTimeout(t ?? undefined);
  }, [said]);
  const heading = kind === 'daily' ? 'Today' : 'This week';
  const onShare = async () => {
    const how = await share(
      `Linesmith · ${kind === 'daily' ? 'Daily' : 'Weekly'} challenge, ${when(kind, now)} · ${city.name} · ${c.text}`,
      challengeLink(kind, c.key),
    );
    const text = how === 'copied' ? 'Copied' : how === 'failed' ? "Couldn't copy" : null;
    if (text) setSaid({ text });
  };
  return (
    <section aria-labelledby={id} className="grid">
      <Card className="content-start">
        <CityPreview city={city} playing={false} />
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h2 id={id} className="font-display text-xl font-bold">
            {heading}
          </h2>
          <span className="text-sm text-text-2">{when(kind, now)}</span>
        </div>
        <p className="flex flex-wrap items-center gap-2 text-sm text-text-2">
          {city.name}
          <Badge>{c.title}</Badge>
        </p>
        <p className="text-lg">{c.text}</p>
        <p className="flex min-h-6 flex-wrap items-center gap-2 text-sm text-text-2 tabular-nums">
          {!loaded ? null : record ? (
            <>
              {record.best.won && <Badge tone="success">Done</Badge>}
              Best: {record.best.label}
              <span className="text-text-3">
                {record.attempts === 1 ? '1 try' : `${record.attempts} tries`}
              </span>
            </>
          ) : (
            'Not played yet'
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            aria-describedby={id}
            onClick={() => navigate('game', { challenge: kind })}
          >
            Play
          </Button>
          <Button aria-describedby={id} onClick={() => void onShare()}>
            {said?.text ?? 'Share'}
          </Button>
        </div>
        <p role="status" className="sr-only">
          {said?.text}
        </p>
        {SERVER && <Board kind={kind} at={c.key} ready={sent} />}
      </Card>
    </section>
  );
}

export function DailyScreen() {
  const { back } = useNav();
  const id = useId();
  const [now] = useState(() => new Date());
  const [records, setRecords] = useState<Map<string, ChallengeRecord> | null>(null);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    let live = true;
    void allRecords().then((r) => live && setRecords(r));
    if (SERVER) void flush().then(() => live && setSent(true));
    return () => void (live = false);
  }, []);
  const daily = challengeFor('daily', now);
  const weekly = challengeFor('weekly', now);
  const played = (key: string) => !!records?.has(key);
  const days = lastDays(now, STRIP_DAYS);
  const run = records ? streak(played, now) : 0;

  return (
    <div className="grid h-full grid-rows-[auto_1fr] gap-6 overflow-y-auto p-6 md:p-12 short:gap-3 short:px-6 short:py-3">
      <header className="grid justify-items-start gap-2 short:flex short:items-center short:gap-3">
        <Button variant="ghost" size="sm" onClick={back}>
          Back
        </Button>
        <h1 className="font-display text-2xl font-bold md:text-3xl short:text-2xl">Daily Dispatch</h1>
      </header>
      <div className="grid content-start gap-6">
        <section aria-labelledby={id} className="grid gap-3">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h2 id={id} className="text-micro text-text-3 uppercase">
              Last 14 days
            </h2>
            <p className="text-sm text-text-2 tabular-nums">
              {!records ? null : run ? `${run} ${run === 1 ? 'day' : 'days'} in a row` : 'No streak yet'}
            </p>
          </div>
          {/* A row of 14 is 440 px: narrower, two weeks of 7, so each column is one weekday (UI-023) */}
          <ol className="grid w-fit grid-cols-7 gap-2 sm:flex">
            {days.map((k) => {
              const d = new Date(`${k}T12:00:00Z`);
              return (
                <li key={k} className="grid w-6 justify-items-center gap-1 text-xs text-text-3">
                  <span
                    aria-hidden
                    className={cx(
                      'size-3 rounded-full border-2',
                      played(k) ? 'border-accent bg-accent' : 'border-text-3',
                    )}
                  />
                  <span aria-hidden>{utc(d, { weekday: 'narrow' })}</span>
                  <span className="sr-only">
                    {utc(d, { weekday: 'long', day: 'numeric', month: 'long' })}:{' '}
                    {played(k) ? 'played' : 'not played'}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
        <div className="grid gap-4 md:grid-cols-2 xl:max-w-5xl">
          <ChallengeCard
            kind="daily"
            challenge={daily}
            now={now}
            record={records?.get(daily.key)}
            loaded={!!records}
            sent={sent}
          />
          <ChallengeCard
            kind="weekly"
            challenge={weekly}
            now={now}
            record={records?.get(weekly.key)}
            loaded={!!records}
            sent={sent}
          />
        </div>
      </div>
    </div>
  );
}
