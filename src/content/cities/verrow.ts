// Verrow (MAP-003): the starter city. One slow river bends north to south just west of the centre, so the
// first lines meet a bridge early. Original geography, fixed by hand.
import type { CityConfig } from '@/sim/types';
import { pts, rect } from './points';

export const verrow: CityConfig = {
  id: 'verrow',
  name: 'Verrow',
  tagline: 'A river city with room to spread out. Good for a first game.',
  bounds: { w: 1600, h: 1000 },
  center: { x: 780, y: 470 },
  water: [
    // the river, bank to bank, entering at the top edge and leaving at the bottom
    pts([
      489, 0, 496, 29, 505, 59, 517, 94, 535, 127, 560, 154, 587, 174, 611, 191, 628, 208, 642, 228, 655, 250,
      662, 271, 664, 286, 659, 301, 645, 320, 627, 342, 609, 366, 595, 389, 579, 413, 566, 440, 561, 471, 567,
      501, 581, 530, 600, 557, 625, 580, 656, 599, 692, 613, 728, 625, 763, 636, 799, 645, 834, 651, 864, 657,
      887, 666, 906, 679, 923, 696, 937, 715, 947, 732, 951, 749, 951, 770, 952, 799, 959, 831, 972, 861, 988,
      889, 1005, 916, 1021, 940, 1038, 964, 1055, 988, 1070, 1000, 1081, 1000, 1139, 1000, 1128, 964, 1112,
      944, 1095, 922, 1079, 900, 1063, 877, 1046, 853, 1031, 830, 1021, 809, 1017, 790, 1015, 767, 1013, 738,
      1003, 708, 987, 680, 967, 655, 942, 633, 913, 614, 879, 602, 843, 596, 809, 591, 777, 584, 743, 575,
      709, 564, 678, 553, 655, 540, 637, 524, 622, 505, 613, 486, 609, 469, 612, 455, 621, 437, 636, 416, 651,
      394, 666, 373, 685, 351, 704, 325, 716, 294, 714, 260, 704, 229, 689, 200, 672, 172, 649, 148, 623, 128,
      600, 110, 585, 93, 574, 70, 564, 41, 556, 12, 551, 0,
    ]),
  ],
  crossingSkin: 'bridge',
  start: { lines: 3, locos: 3, cars: 0, crossings: 3, interchanges: 0 },
  maxLines: 6,
  growth: { r0: 220, rPerWeek: 70 },
  landmarkZones: {
    air: rect(1360, 160, 1540, 400), // out at the east edge
    sta: rect(300, 560, 470, 740), // across the river, off-centre
    uni: rect(880, 180, 1060, 330),
    prk: rect(760, 700, 900, 860), // on the southern bend
  },
  difficulty: 1,
  accent: 'verrow',
  ambient: { layer: 'water', hum: 260 },
};
