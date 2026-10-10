import { expect, test } from 'vitest';
import { CITIES } from '@/content/cities';
import { rulesFor } from '@/sim/modes';
import type { SimEvent, World } from '@/sim/types';
import { createWorld } from '@/sim/world';
import { createHudStore, derive, HUD_INTERVAL_MS } from './hud-store';

const FRAME = 1000 / 60;

function setup() {
  const world: World = createWorld(3, CITIES.verrow!, rulesFor('classic'));
  const store = createHudStore(
    () => world,
    () => ({ speed: 1, paused: false }),
  );
  let publishes = 0;
  store.subscribe(() => publishes++);
  return { world, store, publishes: () => publishes };
}

test('60 frames with nothing changed publish nothing', () => {
  const s = setup();
  for (let i = 0; i < 60; i++) s.store.frame(FRAME, []);
  expect(s.publishes()).toBe(0);
});

test(`a score change is published once, within ${HUD_INTERVAL_MS} ms`, () => {
  const s = setup();
  s.store.frame(FRAME, []);
  s.world.stats.delivered = 5;
  let at = -1;
  for (let i = 1; i <= 60; i++) {
    s.store.frame(FRAME, []);
    if (at < 0 && s.publishes()) at = i * FRAME;
  }
  expect(s.publishes()).toBe(1);
  expect(at).toBeLessThanOrEqual(HUD_INTERVAL_MS + 1e-9);
  expect(s.store.getSnapshot().score).toBe(5);
});

test.each<SimEvent['e']>(['gameOver', 'weekEnded', 'rejected', 'netChanged'])(
  '%s publishes on the same frame',
  (e) => {
    const s = setup();
    s.world.status = 'over';
    s.store.frame(FRAME, [{ tick: 0, e } as SimEvent]);
    expect(s.publishes()).toBe(1);
    expect(s.store.getSnapshot().status).toBe('over');
  },
);

test('an urgent event with nothing changed still publishes nothing', () => {
  const s = setup();
  s.store.frame(FRAME, [{ tick: 0, e: 'rejected', cmd: 'line.delete', reason: 'unknownId' }]);
  expect(s.publishes()).toBe(0);
});

test('unchanged fields keep their identity, so selectors see no change', () => {
  const s = setup();
  const a = s.store.getSnapshot();
  s.world.stats.delivered = 1;
  s.store.frame(HUD_INTERVAL_MS, []);
  const b = s.store.getSnapshot();
  expect(b).not.toBe(a);
  for (const k of ['inv', 'owned', 'lines', 'crowding', 'offer'] as const) expect(b[k], k).toBe(a[k]);

  s.world.lines.push({ id: 99, slot: 0, stops: [1, 2], loop: false, crossings: 0 });
  s.store.frame(HUD_INTERVAL_MS, []);
  const c = s.store.getSnapshot();
  expect(c.lines).not.toBe(b.lines);
  expect(c.lines).toEqual([{ id: 99, slot: 0, stops: 2, trains: 0 }]);
  expect(c.inv).toBe(b.inv);

  s.world.inv.owned.lines++; // mutated in place, as the sim does: the snapshot must hold a copy
  s.store.frame(HUD_INTERVAL_MS, []);
  expect(s.store.getSnapshot().owned).not.toBe(c.owned);
});

test('in Zen every line slot is open and nothing has a count (MODE-002)', () => {
  const zen = derive(createWorld(1, CITIES.verrow!, rulesFor('zen')), 1, false);
  expect(zen).toMatchObject({ unlimited: true, owned: { lines: CITIES.verrow!.maxLines } });
  const classic = derive(createWorld(1, CITIES.verrow!, rulesFor('classic')), 1, false);
  expect(classic).toMatchObject({ unlimited: false, owned: { lines: CITIES.verrow!.start.lines } });
});

test('in Endless the HUD has the lost count, and offers come with deliveries (MODE-003)', () => {
  const w = createWorld(1, CITIES.verrow!, rulesFor('endless'));
  w.stats.lost = 7;
  expect(derive(w, 1, false)).toMatchObject({ lost: 7, ridership: true });
  expect(derive(createWorld(1, CITIES.verrow!, rulesFor('classic')), 1, false).ridership).toBe(false);
});

test('the tide dial: the rush on now or coming next, and nothing with Living City off (TIDES-003)', () => {
  const dial = (tick: number, tides = true) => {
    const w = createWorld(3, CITIES.verrow!, rulesFor('classic', { tides }));
    w.tick = tick;
    return derive(w, 1, false).tide;
  };
  // Monday: dawn turns at 90 into the morning rush (to 210), midday at 360 into the evening rush (to 480)
  expect(dial(30)).toEqual({ at: 0.05, rush: 'Morning rush', soon: true, from: 0.15, to: 0.35 });
  expect(dial(150)).toEqual({ at: 0.25, rush: 'Morning rush', soon: false, from: 0.15, to: 0.35 });
  expect(dial(300)).toMatchObject({ rush: 'Evening rush', soon: true, from: 0.6, to: 0.8 });
  expect(dial(500)).toMatchObject({ rush: null }); // night: the next part is a quiet dawn
  expect(dial(5 * 600 + 30)).toMatchObject({ rush: null }); // Saturday has no rushes
  expect(dial(150, false)).toBeNull();
  // Between steps the dial keeps its identity, so the clock doesn't re-render
  const w = createWorld(3, CITIES.verrow!, rulesFor('classic'));
  const first = derive(w, 1, false);
  w.tick = 5;
  expect(derive(w, 1, false, first).tide).toBe(first.tide);
});
