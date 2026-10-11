// The playable cities, by id (MAP-003, MAP-004), in City Select's order: the two open from the start, then the two
// that a game opens.
import type { CityConfig } from '@/sim/types';
import { highmere } from './highmere';
import { portCalla } from './port-calla';
import { sevenFords } from './seven-fords';
import { verrow } from './verrow';

export const CITIES: Record<string, CityConfig> = {
  verrow,
  'port-calla': portCalla,
  'seven-fords': sevenFords,
  highmere,
};
