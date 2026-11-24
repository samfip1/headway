import { expect, test } from 'vitest';
import { stationName } from '@/sim/names';
import { makeWorld } from '@/sim/testing';
import type { SimEvent } from '@/sim/types';
import { spoken } from './spoken';

const w = makeWorld({ stations: [['hos', 100, 100]] });
const s = w.stations[0]!;
const say = (e: SimEvent) => spoken(e, w, 'bridge', (r) => `no: ${r}`);
const offer = { options: ['car', 'line'] as const } as never;

test('the events a player needs to hear, in words, ranked', () => {
  const name = stationName(w.seed, s);
  expect(say({ tick: 0, e: 'crowdWarn', station: s.id, level: 0.5 })).toEqual([
    `${name} is crowding: 50 %`,
    0,
  ]);
  expect(say({ tick: 0, e: 'crowdWarn', station: s.id, level: 0.8 })).toEqual([
    `${name} is crowding: 80 %`,
    1,
  ]);
  expect(say({ tick: 0, e: 'weekEnded', week: 2, offer })).toEqual([
    'Week 2 complete. Choose an upgrade.',
    0,
  ]);
  expect(say({ tick: 0, e: 'upgradeApplied', kind: 'crossings' })).toEqual(['2 bridges added', 0]);
  expect(say({ tick: 0, e: 'upgradeApplied', kind: 'car' })).toEqual(['Carriage added', 0]);
  expect(say({ tick: 0, e: 'rejected', cmd: 'train.add', reason: 'noLoco' })).toEqual(['no: noLoco', 1]);
  expect(say({ tick: 0, e: 'delivered', station: s.id, n: 1, line: 1 })).toBeNull();
});

test('game over: how it ended and the score, at once', () => {
  const over = makeWorld({ stations: [['hos', 100, 100]] });
  over.over = { cause: over.stations[0]!.id } as never;
  over.stats.delivered = 1234;
  const [text, rank] = spoken({ tick: 0, e: 'gameOver', station: null }, over, 'bridge', String)!;
  expect(text).toBe(`${stationName(over.seed, over.stations[0]!)} couldn't cope. 1,234 delivered.`);
  expect(rank).toBe(2);
});
