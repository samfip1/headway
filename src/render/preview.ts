// City Select's map previews (UI-013, design spec §9C): each city at week 5 on a fixed seed, drawn by the game's own
// layers into the card's canvas. The network is the balance bot's (sim/bot.ts) playing that seed, about 100 ms a
// city, built once per page load and after the screen has painted. Waiting passengers, crowding and the overlays
// are left out: by week 5 the bot's stations are full, and a preview is a picture of the city, not of the bot.
import { createGame, type Game } from '@/engine/game';
import { playUntil } from '@/sim/bot';
import { TICKS_PER_WEEK } from '@/sim/clock';
import { rulesFor } from '@/sim/modes';
import type { CityConfig, World } from '@/sim/types';
import { createWorld } from '@/sim/world';
import { bboxOf, type Box, Camera, inset } from './camera';
import { land } from './layers/land';
import { lines } from './layers/lines';
import { stations } from './layers/stations';
import { trains } from './layers/trains';
import { water } from './layers/water';
import { createRenderer, type LayerList } from './renderer';
import { readTokens, refreshTokens } from './theme';

const SEED = 1;
const WEEK = 5;
/**
 * The layers keep some things a minimum size on screen for play (a station symbol is at least 12 CSS px), which in
 * a thumbnail hides the lines under the stations. The preview tells the renderer its canvas is SHRINK times larger
 * at 1/SHRINK the pixel ratio: the world lands on the same device pixels, and the minimums shrink by SHRINK.
 */
const SHRINK = 2.4;
/** CSS px kept clear round the stations. */
const PAD = 8;
const RULES = rulesFor('classic', { gameOver: false });
const LAYERS: LayerList = { world: [land, water, lines, stations, trains], screen: [] };
// ponytail: built on the main thread, ~100 ms a city; move it to a worker if slow phones stutter on this screen
const worlds = new Map<string, World>();

/** The city at the start of week 5, as the bot plays SEED. Kept for the page's life; hovering moves it on. */
export function previewWorld(city: CityConfig): World {
  let w = worlds.get(city.id);
  if (!w) {
    w = createWorld(SEED, city, RULES);
    playUntil(w, (WEEK - 1) * TICKS_PER_WEEK + 1); // one tick in: week 4's upgrade is waiting at the turn
    worlds.set(city.id, w);
  }
  return w;
}

export interface Preview {
  /** The canvas's CSS size and backing scale, as GameCanvas reports them. */
  resize(cssW: number, cssH: number, scale: number): void;
  /** On: the trains run at 1× (the whole sim, which is cheap at this size) until it is called with false. */
  play(on: boolean): void;
  dispose(): void;
}

/** Draws `city`'s preview into `canvas`, framed on its stations, and again whenever the theme changes. */
export function createPreview(canvas: HTMLCanvasElement, city: CityConfig): Preview {
  const camera = new Camera(city.bounds);
  camera.pad = inset(PAD * SHRINK);
  const box: Box = { x0: 0, y0: 0, x1: 0, y1: 0 };
  const frame = () => world && bboxOf(world.stations, box) && camera.fit(box);
  // Reduced: a first frame drawn with channels snapped, so nothing is caught halfway through easing in.
  const r = createRenderer(canvas, { camera, theme: readTokens(), motion: 'reduced', layers: LAYERS });
  let world: World | null = null;
  let game: Game | null = null;
  let wanted = false; // hovered before the world was ready
  const draw = () => {
    if (!world || game) return;
    frame();
    r.draw(world, 0, 0);
  };
  const start = () => {
    if (!world || game) return;
    game = createGame({
      cityId: city.id,
      rules: RULES,
      seed: SEED,
      from: { world, log: [] },
      autoPause: () => false,
      renderer: {
        draw(w, alpha, dt, events) {
          if (w.offer) game?.queue({ t: 'upgrade.choose', pick: 0 }); // a long hover reaches the next week
          r.draw(w, alpha, dt, events);
        },
      },
    });
  };
  const build = setTimeout(() => {
    world = previewWorld(city);
    if (wanted) start();
    else draw();
  });
  const restyle = () => {
    refreshTokens();
    r.setTheme(readTokens(), 'reduced');
    draw();
  };
  const attrs = new MutationObserver(restyle);
  attrs.observe(document.documentElement, { attributeFilter: ['data-theme'] });

  return {
    resize(w, h, scale) {
      r.resize(w * SHRINK, h * SHRINK, scale / SHRINK);
      draw();
    },
    play(on) {
      wanted = on;
      if (on) return start();
      game?.dispose();
      game = null;
    },
    dispose() {
      clearTimeout(build);
      attrs.disconnect();
      game?.dispose();
      r.dispose();
    },
  };
}

/**
 * A still of `city` at week 5 (CITY-006's map library): the same picture as a City Select card, drawn once into a
 * canvas of its own in the theme of the moment, as a WebP data URL. Not cached, because a map changes between saves
 * and keeps its id. About 100 ms.
 */
export function thumbnail(city: CityConfig, w = 320, h = 200): string {
  const world = createWorld(SEED, city, RULES);
  playUntil(world, (WEEK - 1) * TICKS_PER_WEEK + 1);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const camera = new Camera(city.bounds);
  camera.pad = inset(PAD * SHRINK);
  const r = createRenderer(canvas, { camera, theme: readTokens(), motion: 'reduced', layers: LAYERS });
  r.resize(w * SHRINK, h * SHRINK, 1 / SHRINK);
  const box: Box = { x0: 0, y0: 0, x1: 0, y1: 0 };
  if (bboxOf(world.stations, box)) camera.fit(box);
  r.draw(world, 0, 0);
  r.dispose();
  return canvas.toDataURL('image/webp', 0.85);
}
