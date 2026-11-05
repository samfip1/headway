// The attract demo (UI-012) still plays as recorded: a change to the simulation that moves a station or an id
// shows up here as a refused command, and the demo needs re-recording (D-90).
import { expect, test } from 'vitest';
import { applyCommand } from '@/sim/commands';
import { step } from '@/sim/step';
import type { SimEvent } from '@/sim/types';
import { createWorld } from '@/sim/world';
import { CITIES } from './cities';
import { DEMO } from './demo';

test('every demo command is accepted on its tick, and the run lasts to week 4', () => {
  const w = createWorld(DEMO.seed, CITIES[DEMO.cityId]!, DEMO.rules);
  const ev: SimEvent[] = [];
  let next = 0;
  while (w.tick < DEMO.end) {
    while (next < DEMO.commands.length && DEMO.commands[next]!.tick <= w.tick)
      applyCommand(w, DEMO.commands[next++]!.cmd, ev);
    step(w, [], ev);
  }
  expect(ev.filter((e) => e.e === 'rejected')).toEqual([]);
  expect(next).toBe(DEMO.commands.length);
  expect(w.status).not.toBe('over');
  expect(w.lines.length).toBeGreaterThanOrEqual(3);
  expect(w.stations.every((s) => w.lines.some((l) => l.stops.includes(s.id)))).toBe(true);
});
