// Port Calla (MAP-003): a harbour town round a bay that opens south, with two islands that only tunnels reach. Fewer crossings and
// line slots than Verrow, and a little busier. Original geography, fixed by hand. A port town that empties out in the
// evening: its rush home is stronger than the default (TIDES-001).
import { DEFAULT_TIDES } from '@/content/balance';
import type { CityConfig } from '@/sim/types';
import { pts, rect } from './points';

export const portCalla: CityConfig = {
  id: 'port-calla',
  name: 'Port Calla',
  tagline: 'Built around a bay, with two islands and not many tunnels to reach them.',
  bounds: { w: 1600, h: 1000 },
  center: { x: 720, y: 420 },
  water: [
    // the bay: its west shore from the bottom edge, round the head below the town, along the north shore and
    // down the east headland to the right edge; then the map edges close it, so it opens to the south
    pts([
      1120, 1000, 1104, 975, 1080, 939, 1050, 905, 1014, 877, 972, 851, 930, 825, 888, 799, 846, 773, 810,
      745, 781, 713, 758, 679, 745, 645, 743, 611, 750, 576, 765, 545, 789, 517, 822, 491, 860, 470, 903, 452,
      951, 438, 1000, 430, 1050, 428, 1101, 432, 1150, 440, 1197, 451, 1242, 466, 1280, 485, 1309, 508, 1331,
      536, 1350, 565, 1365, 597, 1375, 631, 1385, 665, 1393, 700, 1400, 734, 1410, 765, 1424, 793, 1441, 817,
      1460, 830, 1482, 827, 1506, 814, 1530, 800, 1556, 786, 1582, 771, 1600, 760, 1600, 1000,
    ]),
    // two islands in the bay (inside it, so even-odd makes them land)
    pts([
      950, 640, 968, 621, 994, 607, 1020, 600, 1046, 603, 1072, 614, 1090, 630, 1098, 654, 1098, 684, 1090,
      710, 1072, 729, 1046, 743, 1020, 750, 994, 747, 968, 736, 950, 720, 942, 696, 942, 666,
    ]),
    pts([
      1190, 590, 1209, 575, 1236, 568, 1260, 570, 1278, 584, 1293, 607, 1300, 630, 1297, 653, 1286, 675, 1270,
      690, 1247, 695, 1220, 692, 1200, 680, 1189, 653, 1185, 618,
    ]),
  ],
  crossingSkin: 'tunnel',
  start: { lines: 3, locos: 3, cars: 0, crossings: 2, interchanges: 0 },
  maxLines: 5,
  growth: { r0: 200, rPerWeek: 70 },
  landmarkZones: {
    air: rect(80, 300, 260, 520), // out at the west edge
    sta: rect(900, 120, 1080, 280), // north of the bay, off-centre
    hbr: pts([760, 480, 940, 440, 960, 560, 820, 640]), // on the bay shore
    hos: rect(520, 200, 660, 320),
  },
  difficulty: 1.1,
  tides: {
    spawn: { ...DEFAULT_TIDES.spawn, pm: { by: { off: 2.8 } } }, // [T]
    dest: { ...DEFAULT_TIDES.dest, pm: { by: { res: 3 } } }, // [T]
  },
  accent: 'port-calla',
  ambient: { layer: 'harbour', hum: 200 },
};
