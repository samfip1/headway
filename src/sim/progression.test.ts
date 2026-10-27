import { describe, expect, test } from 'vitest';
import { OFFER_AMOUNTS } from '@/content/balance';
import { TICKS_PER_WEEK } from './clock';
import { applyCommand } from './commands';
import { inventoryInvariant } from './inventory';
import { rulesFor } from './modes';
import { makeOffer } from './progression';
import { step } from './step';
import { makeWorld, run, testRules } from './testing';
import type { OfferKind, SimEvent, World } from './types';

const choose = (w: World, pick: 0 | 1) => {
  const ev: SimEvent[] = [];
  applyCommand(w, { t: 'upgrade.choose', pick }, ev);
  return ev;
};
/** Play `weeks` weeks, always taking option `pick`; returns each week's offer. */
const offers = (w: World, weeks: number, pick: (week: number) => 0 | 1 = () => 0) =>
  Array.from({ length: weeks }, (_, i) => {
    run(w, TICKS_PER_WEEK);
    const options = w.offer!.options;
    choose(w, pick(i));
    return options;
  });

test('golden: the offers for the first 10 weeks of seed 42', () => {
  expect(offers(makeWorld({ seed: 42 }), 10).map((o) => o.join('+'))).toMatchInlineSnapshot(`
    [
      "car+interchange",
      "car+crossings",
      "line+car",
      "interchange+line",
      "interchange+line",
      "car+interchange",
      "line+interchange",
      "crossings+car",
      "crossings+car",
      "interchange+crossings",
    ]
  `);
});

describe('the end of a week', () => {
  test('grants a locomotive, offers two different upgrades, pauses, and says so', () => {
    const w = makeWorld();
    const locos = w.inv.locos;
    const ev = run(w, TICKS_PER_WEEK);
    expect(w.status).toBe('awaitingUpgrade');
    expect(w.inv.locos).toBe(locos + 1);
    expect(w.inv.owned.locos).toBe(locos + 1);
    const [a, b] = w.offer!.options;
    expect(a).not.toBe(b);
    expect(ev).toEqual([{ tick: TICKS_PER_WEEK, e: 'weekEnded', week: 1, offer: w.offer }]);
  });

  test('freezes the world until a choice is made', () => {
    const w = makeWorld();
    run(w, TICKS_PER_WEEK);
    const frozen = JSON.stringify(w);
    for (let i = 0; i < 100; i++) step(w, [], []);
    expect(JSON.stringify(w)).toBe(frozen);
    choose(w, 1);
    step(w, [], []);
    expect(w.tick).toBe(TICKS_PER_WEEK + 1);
  });

  test("makes no offer when the rules' upgrades are not weekly", () => {
    const w = makeWorld({ rules: rulesFor('classic', { upgrades: 'none' }) });
    run(w, TICKS_PER_WEEK);
    expect(w.status).toBe('running');
    expect(w.offer).toBeNull();
  });
});

describe('upgrade.choose', () => {
  test.each<[OfferKind, keyof World['inv']['owned']]>([
    ['line', 'lines'],
    ['car', 'cars'],
    ['interchange', 'interchanges'],
    ['crossings', 'crossings'],
  ])('%s grants %s', (kind, resource) => {
    const w = makeWorld();
    run(w, TICKS_PER_WEEK);
    w.offer = { options: [kind, kind === 'car' ? 'line' : 'car'] }; // test setup: force the option under test
    const before = w.inv[resource];
    expect(choose(w, 0)).toEqual([{ tick: TICKS_PER_WEEK, e: 'upgradeApplied', kind }]);
    expect(w.inv[resource]).toBe(before + OFFER_AMOUNTS[kind]);
    expect(w).toMatchObject({ status: 'running', offer: null });
    expect(inventoryInvariant(w)).toEqual([]);
  });

  test('is rejected when no offer is open, or for a pick that is not 0 or 1', () => {
    const w = makeWorld();
    expect(choose(w, 0)).toEqual([{ tick: 0, e: 'rejected', cmd: 'upgrade.choose', reason: 'notAllowed' }]);
    run(w, TICKS_PER_WEEK);
    expect(choose(w, 7 as 0)[0]).toMatchObject({ e: 'rejected', reason: 'notAllowed' });
    expect(w.status).toBe('awaitingUpgrade');
  });
});

describe('makeOffer', () => {
  test('never offers a line at the line cap (the city maximum, or a lower rules cap)', () => {
    for (const [maxLines, lineCap] of [
      [3, undefined],
      [5, 3],
    ] as const) {
      const w = makeWorld({ rules: { ...testRules, ...(lineCap ? { lineCap } : {}) } });
      w.city.maxLines = maxLines; // fixture owns 3 line slots
      for (let i = 0; i < 200; i++) expect(makeOffer(w).options).not.toContain('line');
    }
    const open = makeWorld();
    expect(Array.from({ length: 200 }, () => makeOffer(open).options).flat()).toContain('line');
  });

  test('the offers stream stays aligned whatever is chosen', () => {
    const a = makeWorld({ seed: 9 });
    const b = makeWorld({ seed: 9 });
    offers(a, 6, () => 0);
    offers(b, 6, (i) => (i % 2 ? 0 : 1));
    expect(a.rng.offers).toEqual(b.rng.offers);
  });

  test('is deterministic per seed', () => {
    expect(offers(makeWorld({ seed: 3 }), 5)).toEqual(offers(makeWorld({ seed: 3 }), 5));
    expect(offers(makeWorld({ seed: 4 }), 5)).not.toEqual(offers(makeWorld({ seed: 3 }), 5));
  });
});
