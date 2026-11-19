// Endless (MODE-003): no game over. An overflowing station's excess give up and count as lost, upgrades come every
// so many deliveries, and the player ends the run. An hour of bot play checks the accounting.
import { describe, expect, test } from 'vitest';
import { RIDERSHIP_OFFERS, TICK_HZ, WEEKLY_FREE_LOCOS } from '@/content/balance';
import { CITIES } from '@/content/cities';
import { playUntil } from './bot';
import { applyCommand } from './commands';
import { MODES, rulesErrors, rulesFor } from './modes';
import { ridershipOffer } from './progression';
import { capacityOf } from './queues';
import { step } from './step';
import type { SimEvent, World } from './types';
import { createWorld } from './world';

const city = CITIES.verrow!;
const endless = (seed = 3) => createWorld(seed, city, rulesFor('endless'));
function started(w: World) {
  for (let i = 0; i < 60; i++) step(w, [], []);
  return w;
}
/** Everyone the run made is somewhere: delivered, gave up, waiting or on a train. */
const accounted = (w: World) =>
  w.stats.delivered +
  w.stats.lost +
  w.stations.reduce((n, s) => n + s.waiting.length, 0) +
  w.trains.reduce((n, t) => n + t.riders.length, 0);

test('the preset is valid rules; only a ridership world counts towards offers', () => {
  expect(rulesErrors(MODES.endless)).toEqual([]);
  expect(endless().ridership).toEqual({ next: 150, gap: 150 });
  expect(createWorld(3, city, rulesFor('classic')).ridership).toBeUndefined();
});

describe('offers come with deliveries', () => {
  test('at 150, then 165 more, then 181.5 more: a locomotive and a pick each time, and the world waits', () => {
    const w = started(endless());
    const offers: number[] = [];
    for (let d = 0; d <= 700; d++) {
      w.stats.delivered = d; // test setup: deliveries without the trains
      const ev: SimEvent[] = [];
      const locos = w.inv.locos;
      ridershipOffer(w, ev);
      if (!ev.length) continue;
      offers.push(d);
      expect(ev).toEqual([{ tick: w.tick, e: 'offerEarned', delivered: d, offer: w.offer }]);
      expect(w.status).toBe('awaitingUpgrade');
      expect(w.inv.locos).toBe(locos + WEEKLY_FREE_LOCOS);
      applyCommand(w, { t: 'upgrade.choose', pick: 0 }, ev);
      expect(w.status).toBe('running');
    }
    expect(offers).toEqual([150, 315, 497, 697]); // 150 + 165 + 181.5 + 199.65 = 696.15
    expect(RIDERSHIP_OFFERS).toEqual({ first: 150, growth: 1.1 });
  });

  test('no weekly offer: the week turns and the game runs on', () => {
    const w = endless();
    const ev: SimEvent[] = [];
    for (let i = 0; i < 7 * 20 * TICK_HZ + 1; i++) step(w, [], ev);
    expect(ev.filter((e) => e.e === 'weekEnded')).toEqual([]);
    expect(w.status).toBe('running');
  });
});

test('a full station: the longest-waiting excess give up and count as lost, and the game goes on', () => {
  const w = started(endless());
  const s = w.stations[0]!;
  const cap = capacityOf(s);
  for (let i = 0; i < cap + 4; i++)
    s.waiting.unshift({ id: 1000 + i, dest: 'off', origin: s.id, bornTick: 0 });
  const first = s.waiting.slice(0, 4).map((p) => p.id); // the longest-waiting
  const ev: SimEvent[] = [];
  while (!ev.some((e) => e.e === 'gaveUp')) step(w, [], ev);
  const gone = ev.find((e) => e.e === 'gaveUp')!;
  expect(gone).toMatchObject({ station: s.id });
  expect(gone.e === 'gaveUp' && gone.n).toBe(w.stats.lost);
  expect(w.stats.lost).toBeGreaterThanOrEqual(4); // and any born there meanwhile
  expect(s.waiting).toHaveLength(cap);
  expect(s.waiting.filter((p) => first.includes(p.id))).toEqual([]);
  expect(s.crowd).toBe(0.5);
  expect(w.status).toBe('running');
  expect(ev.some((e) => e.e === 'gameOver')).toBe(false);
});

describe('ending the run', () => {
  test('refused where the run can be lost', () => {
    const w = started(createWorld(3, city, rulesFor('classic')));
    const ev: SimEvent[] = [];
    applyCommand(w, { t: 'run.end' }, ev);
    expect(ev).toEqual([{ tick: w.tick, e: 'rejected', cmd: 'run.end', reason: 'notAllowed' }]);
    expect(w.status).toBe('running');
  });

  test('in Endless it stops there with a summary and no cause, even with a pick waiting', () => {
    const w = started(endless());
    w.stats.delivered = 150;
    ridershipOffer(w, []);
    const ev: SimEvent[] = [];
    applyCommand(w, { t: 'run.end' }, ev);
    expect(ev).toEqual([{ tick: w.tick, e: 'gameOver', station: null }]);
    expect(w.status).toBe('over');
    expect(w.offer).toBeNull();
    expect(w.over).toMatchObject({ score: 150, ticks: w.tick, cause: null });
    const tick = w.tick;
    step(w, [], []);
    expect(w.tick).toBe(tick);
  });
});

test('an hour of play: no game over, and every passenger accounted for', () => {
  const w = endless(11);
  const hour = 60 * 60 * TICK_HZ;
  playUntil(w, hour);
  expect(w.tick).toBe(hour);
  expect(w.status).not.toBe('over');
  expect(w.stats.lost).toBeGreaterThan(0); // it got busy enough for some to give up
  expect(accounted(w)).toBe(w.stats.spawned);
  // Every offer the deliveries earned was made
  let next: number = RIDERSHIP_OFFERS.first;
  let gap: number = RIDERSHIP_OFFERS.first;
  while (next <= w.stats.delivered) next += gap *= RIDERSHIP_OFFERS.growth;
  expect(w.ridership).toEqual({ next, gap });
}, 60_000);
