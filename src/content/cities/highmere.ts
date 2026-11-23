// Highmere (MAP-004): a town on high ground round a cold lake with an island in it, and two tarns. Tunnels only,
// and few of them. Busy with landmarks, and busiest at night, when the town heads out to them. Original geography,
// drawn from a generated outline and fixed by hand.
import { DEFAULT_TIDES } from '@/content/balance';
import type { CityConfig } from '@/sim/types';
import { pts, rect } from './points';

export const highmere: CityConfig = {
  id: 'highmere',
  name: 'Highmere',
  tagline: 'A high town round a cold lake. Tunnels only, and busiest after dark.',
  bounds: { w: 1600, h: 1000 },
  center: { x: 600, y: 460 },
  water: [
    // the lake, its island (even-odd makes it land), and the two tarns to the west
    pts([
      1351, 544, 1328, 571, 1296, 591, 1265, 607, 1237, 622, 1211, 638, 1183, 652, 1151, 661, 1117, 663, 1082,
      658, 1048, 650, 1015, 644, 980, 642, 940, 640, 895, 635, 851, 620, 818, 595, 803, 560, 805, 524, 820,
      491, 836, 464, 847, 440, 848, 416, 843, 388, 841, 358, 848, 329, 867, 304, 895, 287, 928, 275, 962, 266,
      997, 257, 1035, 250, 1074, 249, 1114, 257, 1150, 276, 1177, 305, 1194, 336, 1207, 364, 1223, 386, 1248,
      404, 1282, 423, 1319, 447, 1348, 478, 1359, 512,
    ]),
    pts([
      1188, 523, 1164, 538, 1132, 539, 1100, 534, 1071, 516, 1040, 495, 1028, 465, 1048, 446, 1061, 427, 1086,
      416, 1120, 423, 1154, 439, 1169, 467, 1177, 492,
    ]),
    pts([
      460, 794, 442, 811, 418, 821, 388, 818, 356, 816, 321, 804, 308, 776, 308, 752, 304, 728, 315, 707, 340,
      696, 371, 690, 403, 706, 424, 727, 451, 744, 471, 771,
    ]),
    pts([
      619, 172, 615, 190, 602, 207, 588, 227, 558, 234, 535, 227, 513, 222, 501, 208, 498, 190, 510, 170, 538,
      161, 562, 151, 591, 144, 610, 156,
    ]),
  ],
  crossingSkin: 'tunnel',
  start: { lines: 3, locos: 3, cars: 0, crossings: 2, interchanges: 0 },
  maxLines: 5,
  growth: { r0: 200, rPerWeek: 75 },
  landmarkZones: {
    uni: rect(1075, 455, 1145, 505), // on the lake's island: only a tunnel reaches it
    sta: rect(1380, 700, 1540, 880),
    air: rect(80, 60, 260, 240),
    hos: rect(620, 560, 760, 680),
    prk: rect(180, 380, 320, 520),
    hbr: rect(1390, 280, 1510, 400), // on the lake's east shore
  },
  landmarkChance: 0.6, // [T] twice the usual: a town of landmarks
  difficulty: 1.25,
  tides: {
    spawn: { ...DEFAULT_TIDES.spawn, night: { others: 1.4 } }, // [T] the night tide
    dest: { ...DEFAULT_TIDES.dest, night: { by: { sta: 3, air: 3, uni: 2, hos: 1.5 } } }, // [T]
  },
  accent: 'highmere',
  ambient: { layer: 'wind', hum: 170 },
  unlock: { kind: 'survive', weeks: 10 },
};
