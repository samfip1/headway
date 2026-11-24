import { expect, test } from 'vitest';
import { Camera } from '@/render/camera';
import type { View } from '@/render/renderer';
import { applyCommand } from '@/sim/commands';
import { stationName } from '@/sim/names';
import { makeWorld } from '@/sim/testing';
import type { Command, Id, SimEvent, World } from '@/sim/types';
import { keyboardRouteTool, readingOrder } from './keyboard-route';

test('reading order: rows from the top, each from the left; a row allows a little slope', () => {
  const at = (x: number, y: number) => ({ pos: { x, y }, n: `${x},${y}` });
  const order = readingOrder([at(300, 110), at(100, 400), at(200, 90), at(50, 100), at(400, 380)]);
  expect(order.map((s) => s.n)).toEqual(['50,100', '200,90', '300,110', '100,400', '400,380']);
});

/** A, B and C in a row, D under them; the tool's commands applied to the world as the game would. */
function setup(
  world = makeWorld({
    stations: [
      ['res', 100, 100],
      ['off', 300, 100],
      ['ret', 500, 100],
      ['hos', 300, 300],
    ],
  }),
) {
  const camera = new Camera(world.city.bounds);
  camera.resize(1000, 1000);
  const view = { selected: null, line: null } as unknown as View;
  const said: string[] = [];
  const sent: Command[] = [];
  const tool = keyboardRouteTool({
    world: () => world,
    view,
    camera,
    commit(cmd) {
      sent.push(cmd);
      const ev: SimEvent[] = [];
      applyCommand(world, cmd, ev);
      tool.see(ev);
    },
    pick: (id: Id) => (view.line = id),
    say: (t) => said.push(t),
  });
  const press = (key: string, shiftKey = false) =>
    tool.key({ key, shiftKey, ctrlKey: false, altKey: false, metaKey: false });
  const name = (i: number) => stationName(world.seed, world.stations[i]!);
  return { world: world as World, view, said, sent, tool, press, name };
}

test('Enter starts it on the first station; Tab and Shift+Tab step through, wrapping; Esc stops', () => {
  const { view, said, press, name, world } = setup();
  expect(press('Tab')).toBe(false); // not on yet: Tab leaves the map
  expect(press('Enter')).toBe(true);
  expect(view.selected).toBe(world.stations[0]!.id);
  expect(said.at(-1)).toBe(
    `Building on the map: Tab moves, Enter adds, Esc stops. ${name(0)}, Residential, 0 waiting`,
  );
  press('Tab');
  press('Tab');
  expect(view.selected).toBe(world.stations[2]!.id);
  press('Tab');
  expect(view.selected).toBe(world.stations[3]!.id); // the next row
  press('Tab');
  expect(view.selected).toBe(world.stations[0]!.id);
  press('Tab', true);
  expect(view.selected).toBe(world.stations[3]!.id);
  expect(press('1')).toBe(false); // the line strip's
  expect(press('Escape')).toBe(true);
  expect(view.selected).toBeNull();
  expect(press('x')).toBe(false);
});

test('a line of three by keyboard: Enter, Enter builds and picks it, Enter adds to the nearer end; then a train', () => {
  const { view, said, sent, press, name, world } = setup();
  press('Enter'); // on A
  press('Enter');
  expect(said.at(-1)).toBe(`A line from ${name(0)}. Tab to its next station and press Enter.`);
  press('Tab');
  press('Enter'); // B
  expect(sent).toEqual([{ t: 'line.create', stops: [world.stations[0]!.id, world.stations[1]!.id] }]);
  expect(view.line).toBe(world.lines[0]!.id);
  expect(said.at(-1)).toBe(`Line 1, Ember, built: ${name(0)} to ${name(1)}`);
  press('Tab');
  press('Enter'); // C, nearer the tail
  expect(world.lines[0]!.stops).toEqual(world.stations.slice(0, 3).map((s) => s.id));
  expect(said.at(-1)).toBe(`${name(2)} added to line 1, Ember`);
  press('Tab');
  press('Enter'); // D is as far from both ends, and a tie goes to the head
  expect(world.lines[0]!.stops[0]).toBe(world.stations[3]!.id);

  world.inv.locos = 1;
  const trains = world.trains.length;
  press('t');
  expect(world.trains.length).toBe(trains + 1);
  expect(said.at(-1)).toBe('A train added to line 1, Ember.');
  press('t');
  expect(said.at(-1)).toBe('No locomotives left.');
});

test('X, C and I, and what each says when it can’t', () => {
  const s = setup(
    makeWorld({
      stations: [
        ['res', 100, 100],
        ['off', 300, 100],
        ['ret', 500, 100],
      ],
      lines: [[0, 1, 2]],
    }),
  );
  const { world, view, said, press, name } = s;
  press('Enter'); // A
  press('x');
  expect(said.at(-1)).toBe('Pick a line first: 1 to 7.');
  view.line = world.lines[0]!.id;
  press('Tab');
  press('x'); // B off the line
  expect(world.lines[0]!.stops).not.toContain(world.stations[1]!.id);
  expect(said.at(-1)).toBe(`${name(1)} taken off line 1, Ember`);
  press('x');
  expect(said.at(-1)).toBe(`${name(1)} isn't on line 1, Ember.`);

  world.inv.cars = 1;
  world.inv.owned.cars = 1;
  press('c');
  expect(world.trains.filter((t) => t.line === world.lines[0]!.id).map((t) => t.cars)).toContain(1);
  press('c');
  expect(said.at(-1)).toBe('No carriages left.');

  world.inv.interchanges = 1;
  world.inv.owned.interchanges = 1;
  press('i');
  expect(world.stations[1]!.interchange).toBe(true);
  press('i');
  expect(said.at(-1)).toBe(`${name(1)} is an interchange already.`);
});
