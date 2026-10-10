import { describe, expect, test, vi } from 'vitest';
import { TICKS_PER_DAY, TICKS_PER_WEEK } from '@/sim/clock';
import { rulesFor } from '@/sim/modes';
import type { SimEvent } from '@/sim/types';
import { createGame, type GameOptions } from './game';
import type { Clock } from './loop';

/** A frame source the test drives by hand, and a document whose visibility it can flip. */
function setup(opts: Partial<GameOptions> = {}) {
  let pending: ((now: number) => void) | undefined;
  let now = 0;
  const clock: Clock = {
    request: (cb) => ((pending = cb), 1),
    cancel: () => (pending = undefined),
  };
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
  const draws: number[] = [];
  const game = createGame({
    cityId: 'verrow',
    rules: rulesFor('classic'),
    seed: 7,
    clock,
    doc: doc as unknown as Document,
    renderer: { draw: (_, alpha) => draws.push(alpha) },
    ...opts,
  });
  const frameAt = (t: number) => {
    const cb = pending;
    pending = undefined;
    now = t;
    cb?.(t);
  };
  frameAt(0); // the first frame only sets the clock
  return {
    game,
    doc,
    draws,
    frameAt,
    pending: () => pending !== undefined,
    /** Real time passing at `fps`, from wherever the clock is now. */
    run(ms: number, fps = 60) {
      const start = now;
      for (let i = 1; i <= Math.round((ms * fps) / 1000); i++) frameAt(start + (i * 1000) / fps);
    },
    hide() {
      doc.visibilityState = 'hidden';
      doc.dispatchEvent(new Event('visibilitychange'));
    },
  };
}

describe('ticks per real second', () => {
  test.each([
    [1, 60, 30],
    [2, 60, 60],
    [4, 60, 120],
    [1, 144, 30],
    [4, 30, 120],
  ] as const)('%d× at %d fps: %d ticks', (speed, fps, want) => {
    const s = setup();
    s.game.setSpeed(speed);
    s.run(1000, fps);
    expect(s.game.world.tick).toBe(want);
    s.run(9000, fps); // and no drift over a longer run
    expect(s.game.world.tick).toBe(want * 10);
  });

  test('paused or at speed 0: none, and the frames are still drawn', () => {
    const s = setup();
    s.game.pause();
    s.run(1000);
    s.game.resume();
    s.game.setSpeed(0);
    s.run(1000);
    expect(s.game.world.tick).toBe(0);
    expect(s.draws).toHaveLength(121);
    s.game.setSpeed(1);
    s.run(1000);
    expect(s.game.world.tick).toBe(30);
  });

  test.each([60, 120, 144, 90])(
    'Battery’s 30 fps limit on a %d Hz display: about 30 draws a second, same game time',
    (hz) => {
      const s = setup({ minFrameMs: () => 1000 / 30 });
      const first = s.draws.length; // setup's opening frame
      s.run(1000, hz);
      expect(s.draws.length - first).toBeGreaterThanOrEqual(28);
      expect(s.draws.length - first).toBeLessThanOrEqual(30);
      s.run(9000, hz);
      expect(s.game.world.tick).toBeGreaterThanOrEqual(299); // 1×: 30 ticks a second, give or take the last frame
    },
  );

  test('a 5 s gap between frames counts as 250 ms; at 4× the 16-tick guard drops the rest', () => {
    const s = setup();
    s.frameAt(5000);
    expect(s.game.world.tick).toBe(7); // 250 ms = 7.5 ticks
    s.game.setSpeed(4);
    s.frameAt(10_000);
    expect(s.game.world.tick).toBe(7 + 16);
    s.run(1000);
    expect(s.game.world.tick).toBe(7 + 16 + 120); // the dropped backlog doesn't come back later
  });

  test('alpha is the fraction of the next tick, in [0, 1)', () => {
    const s = setup();
    s.run(1000);
    expect(s.draws.every((a) => a >= 0 && a < 1)).toBe(true);
    expect(s.draws.slice(1, 3)).toEqual([expect.closeTo(0.5), expect.closeTo(0)]);
  });

  test('no ticks while an upgrade choice is pending, and no catching up afterwards', () => {
    const s = setup({ rules: rulesFor('classic', { gameOver: false }) }); // no lines, so it would end early
    s.game.stepTicks(TICKS_PER_WEEK);
    expect(s.game.world.status).toBe('awaitingUpgrade');
    s.run(1000);
    expect(s.game.world.tick).toBe(TICKS_PER_WEEK);
    s.game.queue({ t: 'upgrade.choose', pick: 0 });
    s.run(1000);
    expect(s.game.world.tick).toBe(TICKS_PER_WEEK + 30);
  });
});

test('alpha holds still once the world stops running, so trains freeze where they are', () => {
  const s = setup();
  s.run(1000 / 60 + 8); // part way into a tick
  const held = s.draws.at(-1)!;
  expect(held).toBeGreaterThan(0);
  (s.game.world as { status: string }).status = 'over';
  s.run(1000);
  expect(new Set(s.draws.slice(-30))).toEqual(new Set([held]));
});

describe('commands', () => {
  test('applied at once, running or paused, and logged with their tick', () => {
    const s = setup();
    s.run(1000); // stations have spawned by now
    const [a, b, c] = s.game.world.stations;
    s.game.queue({ t: 'line.create', stops: [a!.id, b!.id] });
    expect(s.game.world.lines).toHaveLength(1);
    s.game.pause();
    s.run(500);
    s.game.queue({ t: 'line.extend', line: s.game.world.lines[0]!.id, end: 'tail', stop: c!.id });
    s.game.queue({ t: 'line.delete', line: 999 });
    expect(s.game.world.lines[0]!.stops).toHaveLength(3);
    expect(s.game.log.map((l) => [l.tick, l.cmd.t])).toEqual([
      [30, 'line.create'],
      [30, 'line.extend'],
      [30, 'line.delete'],
    ]);
  });

  test('events reach listeners once per frame, until they unsubscribe', () => {
    const s = setup();
    const got: SimEvent[][] = [];
    const off = s.game.onEvents((ev) => got.push([...ev]));
    s.game.queue({ t: 'line.delete', line: 999 });
    expect(got).toHaveLength(0);
    s.run(1000 / 60);
    expect(got).toEqual([[{ tick: 0, e: 'rejected', cmd: 'line.delete', reason: 'unknownId' }]]);
    off();
    s.game.queue({ t: 'line.delete', line: 999 });
    s.run(1000 / 60);
    expect(got).toHaveLength(1);
  });

  test('ignored once the game is over, but still logged', () => {
    const s = setup();
    (s.game.world as { status: string }).status = 'over';
    s.game.queue({ t: 'line.delete', line: 999 });
    const ev: unknown[] = [];
    s.game.onEvents((e) => ev.push(...e));
    s.run(100);
    expect(ev).toEqual([]);
    expect(s.game.log).toHaveLength(1);
  });
});

describe('HUD', () => {
  test('speed and pause show at once, and so does stepTicks', () => {
    const s = setup();
    let n = 0;
    s.game.hud.subscribe(() => n++);
    s.game.setSpeed(4);
    expect([n, s.game.hud.getSnapshot().speed]).toEqual([1, 4]);
    s.game.pause();
    expect([n, s.game.hud.getSnapshot().paused]).toEqual([2, true]);
    s.game.stepTicks(TICKS_PER_DAY); // the test hook publishes too, so tests read a current HUD
    expect([n, s.game.hud.getSnapshot().day]).toEqual([3, 1]);
  });

  test('ten publishes a second or fewer in steady play, at any speed', () => {
    for (const speed of [1, 4] as const) {
      const s = setup({ rules: rulesFor('classic', { gameOver: false }) }); // stations overflow: nothing is served
      let n = 0;
      s.game.hud.subscribe(() => n++);
      s.game.setSpeed(speed);
      n = 0;
      s.run(60_000);
      expect(n, `${speed}×`).toBeGreaterThan(0);
      expect(n / 60, `${speed}×`).toBeLessThanOrEqual(10);
    }
  });
});

describe('visibility and lifecycle', () => {
  test('hiding the tab pauses, and the time away is not game time', () => {
    const s = setup();
    s.hide();
    expect(s.game.paused).toBe(true);
    s.game.resume();
    s.frameAt(60_000);
    expect(s.game.world.tick).toBe(0);
  });

  test('auto-pause can be turned off', () => {
    const s = setup({ autoPause: () => false });
    s.hide();
    expect(s.game.paused).toBe(false);
  });

  test('dispose stops the frames and removes every listener it added', () => {
    const add = vi.spyOn(EventTarget.prototype, 'addEventListener');
    const remove = vi.spyOn(EventTarget.prototype, 'removeEventListener');
    const s = setup();
    s.game.dispose();
    expect(s.pending()).toBe(false);
    expect(remove.mock.calls).toEqual(add.mock.calls);
    add.mockRestore();
    remove.mockRestore();
  });

  test('an unknown city is an error', () => {
    expect(() => setup({ cityId: 'nowhere' })).toThrow(/nowhere/);
  });
});
