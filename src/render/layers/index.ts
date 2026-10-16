// Every layer, in draw order (tech spec §8). To add one, write layers/<name>.ts exporting a LayerFactory and put
// it in its slot below; the comments mark where each planned layer goes.
import type { LayerList } from '../renderer';
import { crowding } from './crowding';
import { edgeIndicators } from './edge-indicators';
import { fx } from './fx';
import { gameOver } from './game-over';
import { land } from './land';
import { lines } from './lines';
import { passengers } from './passengers';
import { preview } from './preview';
import { pulseBadges } from './pulse-badges';
import { pulseFlowLabel, pulseFlows } from './pulse-flows';
import { pulseHeat } from './pulse-heat';
import { stations } from './stations';
import { tide } from './tide';
import { trains } from './trains';
import { water } from './water';

export const LAYERS: LayerList = {
  // World units, through the camera.
  world: [
    land,
    tide, // the land's tint for the part of the day, and the busy districts' glow (TIDES-003)
    water,
    pulseHeat, // Pulse: where passengers appear
    lines, // glow, lines, crossing skins, terminus tabs
    pulseFlows, // Pulse: the busiest journeys, along their routes
    stations,
    crowding, // the timer arcs
    passengers, // queues, and the flies into and out of trains
    trains,
    pulseBadges, // Pulse: wait badges and the bottleneck rings, over the trains so they stay readable
    preview, // the line being drawn
    fx, // delivery sparkles
  ],
  // CSS pixels, over the map.
  screen: [
    pulseFlowLabel, // Pulse: the name of the flow ribbon under the pointer
    gameOver, // the map goes grey and the station that couldn't cope is ringed
    edgeIndicators, // crowding stations out of view
  ],
};
