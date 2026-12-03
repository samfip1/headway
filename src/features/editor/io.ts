// Map files (CITY-007): a map saved as a `.headway-city.json` download, and one read back. A file is untrusted input:
// it is size-capped, parsed inside try/catch and checked as strictly as a shared map before anything keeps it.
import { CITIES } from '@/content/cities';
import { validateCity } from '@/sim/city';
import type { CityConfig } from '@/sim/types';
import { validateDraft } from './validate';

export const EXTENSION = '.headway-city.json';
/** Far past any real map (a busy one is about 20 KB). */
export const MAX_BYTES = 256 * 1024;

/** The file: the format's version, then the map. */
export interface MapFile {
  v: 1;
  config: CityConfig;
}

export type Decoded = { ok: true; config: CityConfig } | { ok: false; errors: string[] };
const fail = (...errors: string[]): Decoded => ({ ok: false, errors });
/** The fields every map has (the ones CityConfig doesn't mark optional). */
const REQUIRED = ['id', 'name', 'bounds', 'center', 'water', 'crossingSkin', 'start', 'maxLines', 'growth'];

export const encodeMap = (config: CityConfig): string =>
  `${JSON.stringify({ v: 1, config } satisfies MapFile, null, 2)}\n`;

/**
 * A map from untrusted text, or every reason it can't be added. It has to pass the editor's own check, so no map is
 * added that couldn't have been saved. Never throws.
 */
export function decodeMap(text: string): Decoded {
  if (text.length > MAX_BYTES) return fail('It is over 256 KB.');
  let x: unknown;
  try {
    x = JSON.parse(text);
  } catch {
    return fail("It isn't a map file.");
  }
  const file = x as Partial<Record<string, unknown>> | null;
  if (typeof file !== 'object' || file === null || Array.isArray(file) || !('config' in file))
    return fail("It isn't a map file.");
  if (file.v !== 1)
    return fail(
      Number.isSafeInteger(file.v) && (file.v as number) > 1
        ? 'It was made by a newer version of the game.'
        : "It isn't a map file.",
    );
  const extra = Object.keys(file).filter((k) => k !== 'v' && k !== 'config');
  if (extra.length) return fail(`It has fields a map file doesn't: ${extra.join(', ')}.`);
  return mapFrom(file.config) ?? fail("It isn't a map file.");
}

/**
 * An untrusted map (a file's, a link's): its strict copy, or the editor's reasons it couldn't be saved. Null when it
 * isn't an object at all.
 */
export function mapFrom(x: unknown): Decoded | null {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return null;
  // Without these it's no map at all: say that, not what each missing field should be
  if (REQUIRED.some((k) => !Object.hasOwn(x, k))) return null;
  // Unlocks are for the game's own cities: a map of yours is open to play
  const { unlock: _unlock, ...config } = x as CityConfig;
  const problems = validateDraft(config);
  const r = validateCity(config, 'strict'); // its copy is what's kept: only the fields the format has
  return problems.length || !r.ok ? fail(...problems.map((p) => p.message)) : { ok: true, config: r.city };
}

/** An uploaded map file, decoded. Never throws. */
export async function readMap(file: Blob): Promise<Decoded> {
  if (file.size > MAX_BYTES) return fail('It is over 256 KB.');
  try {
    return decodeMap(await file.text());
  } catch {
    return fail("The file couldn't be read.");
  }
}

/** The id an imported map is kept under: its own, unless that is a city's or a map's already in the library. */
export const idFor = (config: CityConfig, taken: boolean, fresh: () => string): string =>
  taken || Object.hasOwn(CITIES, config.id) ? fresh() : config.id;

/** Saves the map as a download named after it: "Saltmarsh.headway-city.json". */
export function downloadMap(config: CityConfig): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([encodeMap(config)], { type: 'application/json' }));
  a.download = `${config.name.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'map'}${EXTENSION}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 0); // after the click has started the download
}
