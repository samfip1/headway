// Seven Fords (MAP-004): a braided river crossing the map west to east, split round six islands, so most routes
// across it need two or three crossings and the bridges run out. Original geography, drawn from a generated outline
// and fixed by hand. A weekend town: on Saturday and Sunday more people go out, to the shops, the parks and the game.
import { DEFAULT_TIDES } from '@/content/balance';
import type { CityConfig } from '@/sim/types';
import { pts, rect } from './points';

export const sevenFords: CityConfig = {
  id: 'seven-fords',
  name: 'Seven Fords',
  tagline: 'A river that splits round six islands, and never enough bridges to cross it.',
  bounds: { w: 1600, h: 1000 },
  center: { x: 700, y: 210 },
  water: [
    // the river, bank to bank from the west edge to the east edge; then its islands, which even-odd makes land
    pts([
      0, 486, 89, 504, 127, 516, 159, 524, 187, 525, 209, 522, 229, 515, 250, 506, 273, 493, 301, 476, 333,
      455, 369, 431, 410, 406, 454, 381, 503, 359, 554, 339, 606, 324, 657, 314, 705, 308, 749, 304, 789, 302,
      823, 299, 854, 297, 884, 293, 913, 288, 945, 281, 980, 271, 1019, 259, 1062, 246, 1111, 234, 1164, 223,
      1222, 218, 1282, 220, 1343, 231, 1400, 252, 1452, 279, 1498, 311, 1541, 345, 1579, 380, 1600, 413, 1600,
      446, 1600, 595, 1505, 573, 1461, 551, 1419, 531, 1382, 515, 1348, 505, 1320, 501, 1297, 502, 1278, 506,
      1258, 513, 1236, 522, 1209, 535, 1178, 551, 1141, 570, 1100, 590, 1055, 609, 1007, 626, 956, 641, 906,
      651, 857, 657, 811, 661, 771, 663, 735, 664, 703, 666, 674, 669, 646, 673, 617, 679, 586, 688, 550, 700,
      511, 715, 467, 731, 419, 748, 367, 763, 310, 773, 251, 776, 191, 770, 133, 755, 81, 731, 33, 703, 0,
      671, 0, 638,
    ]),
    pts([
      438, 581, 423, 603, 395, 627, 355, 649, 309, 667, 258, 685, 226, 682, 224, 666, 219, 652, 241, 629, 282,
      605, 332, 585, 371, 581, 407, 577,
    ]),
    pts([
      721, 400, 708, 423, 676, 446, 628, 466, 574, 487, 518, 493, 494, 481, 470, 470, 472, 450, 502, 426, 551,
      402, 607, 393, 657, 386, 710, 383,
    ]),
    pts([
      791, 556, 779, 574, 744, 591, 705, 608, 649, 617, 607, 609, 572, 601, 553, 587, 560, 568, 587, 548, 642,
      538, 691, 533, 747, 528, 782, 539,
    ]),
    pts([
      1063, 432, 1044, 459, 1025, 487, 976, 515, 911, 522, 857, 524, 812, 517, 791, 498, 788, 472, 835, 444,
      890, 425, 946, 403, 1007, 399, 1046, 412,
    ]),
    pts([
      1307, 291, 1308, 308, 1289, 330, 1233, 344, 1182, 352, 1134, 355, 1098, 348, 1071, 335, 1089, 314, 1130,
      296, 1166, 277, 1220, 266, 1269, 266, 1304, 274,
    ]),
    pts([
      1359, 419, 1365, 436, 1329, 449, 1287, 456, 1244, 459, 1205, 455, 1167, 447, 1160, 431, 1183, 416, 1201,
      401, 1239, 390, 1285, 389, 1327, 393, 1345, 406,
    ]),
  ],
  crossingSkin: 'bridge',
  start: { lines: 3, locos: 3, cars: 0, crossings: 4, interchanges: 0 }, // more than Verrow, but each crossing takes two or three
  maxLines: 5,
  growth: { r0: 200, rPerWeek: 70 },
  landmarkZones: {
    prk: rect(880, 435, 970, 490), // on the biggest island
    sta: rect(300, 800, 460, 940), // south of the river
    air: rect(1300, 40, 1520, 170), // out at the north-east corner
    hos: rect(380, 110, 520, 230),
    hbr: rect(1200, 620, 1340, 740), // on the south bank, down the river
  },
  difficulty: 1.2,
  tides: {
    spawn: { ...DEFAULT_TIDES.spawn, weekend: { others: 1.4 } }, // [T]
    dest: { ...DEFAULT_TIDES.dest, weekend: { by: { ret: 2, prk: 2.5, sta: 2.5 } } }, // [T]
  },
  accent: 'seven-fords',
  ambient: { layer: 'rapids', hum: 300 },
  unlock: { kind: 'deliver', n: 500 },
};
