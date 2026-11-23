// Achievements (UI-020): a card for each (PROG-007). An earned one shows its symbol in the accent and the day it was
// earned; one still to earn shows its symbol in outline, and a bar where the records can say how close it is. The two
// secret ones read "???" until they're earned.
import { useState } from 'react';
import { useNav } from '@/app/nav';
import { ACHIEVEMENTS } from '@/content/achievements';
import { earned } from '@/features/achievements';
import { get as getRecords } from '@/persist/records';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Symbol } from '@/ui/Symbol';

const DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

export function Achievements() {
  const { back } = useNav();
  const [got] = useState(earned);
  const [records] = useState(getRecords);
  const count = ACHIEVEMENTS.filter((a) => a.id in got).length;

  return (
    <div className="grid h-full grid-rows-[auto_1fr] gap-6 p-6 md:p-12 short:gap-3 short:px-6 short:py-3">
      <header className="grid justify-items-start gap-2 short:flex short:items-center short:gap-3">
        <Button variant="ghost" size="sm" onClick={back}>
          Back
        </Button>
        <h1 className="font-display text-2xl font-bold md:text-3xl short:text-2xl">Achievements</h1>
        <p className="text-sm text-text-2">{`${count} of ${ACHIEVEMENTS.length} earned`}</p>
      </header>
      <ul
        // A list that scrolls is a tab stop, so the keyboard can scroll it: nothing in it takes focus (D-99).
        ref={(el) => void (el && el.scrollHeight > el.clientHeight && (el.tabIndex = 0))}
        aria-label="Achievements"
        className="-m-1 grid content-start gap-4 overflow-y-auto p-1 md:grid-cols-2 lg:grid-cols-3"
      >
        {ACHIEVEMENTS.map((a) => {
          const when = got[a.id];
          const hidden = a.secret && when === undefined;
          const progress = when === undefined && !hidden ? a.progress?.(records) : undefined;
          return (
            <li key={a.id} className="grid">
              <Card className="content-start gap-2">
                <h2 className="flex items-center gap-3 font-display text-lg font-bold">
                  {when !== undefined ? (
                    <Symbol kind={a.icon} size={24} className="shrink-0 text-accent" />
                  ) : (
                    <Symbol
                      kind={hidden ? 'res' : a.icon}
                      size={24}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2.5}
                      overflow="visible"
                      className="shrink-0 text-text-3"
                    />
                  )}
                  {hidden ? '???' : a.title}
                </h2>
                <p className="text-sm text-text-2">{hidden ? 'A secret. Keep playing.' : a.description}</p>
                {when !== undefined ? (
                  <p className="text-xs text-text-3">{`Earned ${DAY.format(when)}`}</p>
                ) : (
                  progress && (
                    <div className="grid gap-1">
                      <div
                        role="progressbar"
                        aria-label={`${a.title}: ${progress[0].toLocaleString()} of ${progress[1].toLocaleString()}`}
                        aria-valuemin={0}
                        aria-valuemax={progress[1]}
                        aria-valuenow={progress[0]}
                        className="h-1.5 overflow-hidden rounded-full bg-accent/20"
                      >
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${(progress[0] / progress[1]) * 100}%` }}
                        />
                      </div>
                      <span aria-hidden className="text-xs text-text-3 tabular-nums">
                        {`${progress[0].toLocaleString()} of ${progress[1].toLocaleString()}`}
                      </span>
                    </div>
                  )
                )}
              </Card>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
