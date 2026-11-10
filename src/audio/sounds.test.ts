import { describe, expect, it } from 'vitest';
import type { SimEvent, World } from '@/sim/types';
import { ARRIVALS_PER_S, CHORD_AT, createBoard, RATE_MS, type Sound, SWELL } from './sounds';

function setup() {
  let now = 1000;
  const played: [Sound, number][] = [];
  const board = createBoard(
    () => now,
    (s, arg) => played.push([s, arg]),
  );
  const at = (ms: number) => (now = 1000 + ms);
  return { board, played, at };
}

const world = { stations: [{ id: 4, symbol: 'res' }] } as unknown as World;
type NoTick<E = SimEvent> = E extends SimEvent ? Omit<E, 'tick'> : never;
const ev = (e: NoTick) => ({ tick: 0, ...e }) as SimEvent;

describe('sound board', () => {
  it('plays the same sound at most once per RATE_MS', () => {
    const { board, played, at } = setup();
    board.play('press');
    at(RATE_MS - 1);
    board.play('press');
    board.play('invalid'); // a different sound has its own window
    at(RATE_MS);
    board.play('press');
    expect(played.map(([s]) => s)).toEqual(['press', 'invalid', 'press']);
  });

  it('groups a frame of deliveries into one tick, or a triad at CHORD_AT', () => {
    const { board, played, at } = setup();
    board.consume([ev({ e: 'delivered', station: 1, n: 1, line: 0 })], world);
    at(RATE_MS);
    const two = [
      ev({ e: 'delivered', station: 1, n: 1, line: 0 }),
      ev({ e: 'delivered', station: 2, n: CHORD_AT - 1, line: 1 }),
    ];
    board.consume(two, world);
    at(RATE_MS + 10);
    board.consume([ev({ e: 'delivered', station: 1, n: 5, line: 0 })], world); // inside the window: dropped
    expect(played).toEqual([
      ['delivered', 1],
      ['delivered', CHORD_AT],
    ]);
  });

  it('maps events to sounds', () => {
    const { board, played } = setup();
    board.consume(
      [
        ev({ e: 'stationSpawned', station: 4 }),
        ev({ e: 'netChanged', cause: 'line.create' }),
        ev({ e: 'netChanged', cause: 'line.delete' }), // shrinking a line is silent
        ev({ e: 'rejected', cmd: 'train.add', reason: 'noLoco' }),
        ev({ e: 'crowdWarn', station: 4, level: 0.8 }),
        ev({ e: 'boarded', train: 0, station: 4, n: 2 }), // silent
        ev({ e: 'gameOver', station: 4 }),
      ],
      world,
    );
    expect(played).toEqual([
      ['station', 1],
      ['line', 0],
      ['invalid', 0],
      ['crowd', 0.8],
      ['gameOver', 0],
    ]);
  });

  it('swells at the end of a week or an earned offer, higher at the pick and at a challenge won', () => {
    const { board, played, at } = setup();
    board.consume([ev({ e: 'weekEnded', week: 1, offer: { options: ['car', 'line'] } })], world);
    at(RATE_MS);
    board.consume([ev({ e: 'upgradeApplied', kind: 'car' })], world);
    at(2 * RATE_MS);
    board.consume([ev({ e: 'offerEarned', delivered: 150, offer: { options: ['car', 'line'] } })], world);
    at(3 * RATE_MS);
    board.consume([ev({ e: 'gameOver', station: null, result: 'won' })], world);
    expect(played).toEqual([
      ['swell', SWELL.week],
      ['swell', SWELL.upgrade],
      ['swell', SWELL.week],
      ['swell', SWELL.upgrade],
    ]);
  });

  it(`hears ${ARRIVALS_PER_S} train arrivals a second at most, only on screen, panned`, () => {
    const { board, played, at } = setup();
    const arrive = (station: number) => [ev({ e: 'trainArrived', train: 1, station })];
    const pan = (station: number) => (station === 9 ? null : station / 10); // station 9 is off screen
    board.consume(arrive(9), world, pan);
    board.consume(arrive(3), world); // no screen to place it on
    expect(played).toEqual([]);
    for (let i = 0; i < 6; i++) {
      at(i * 100); // 100 ms apart: each clears the 80 ms window, so only the per-second limit stops them
      board.consume(arrive(i), world, pan);
    }
    expect(played).toEqual([0, 1, 2, 3].map((i) => ['arrival', i / 10]));
    at(1000); // a second after the first, one more fits
    board.consume(arrive(5), world, pan);
    at(1050);
    board.consume(arrive(5), world, pan); // the 80 ms window
    expect(played).toHaveLength(ARRIVALS_PER_S + 1);
  });
});
