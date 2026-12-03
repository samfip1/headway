// The map library (CITY-006): the player's own maps on the map editor's first screen, most recently changed first,
// each with its picture, its name and when it last changed. Open edits it, Play starts a game on it (MODE-004: recorded,
// kept as a replay, continued after a reload), Duplicate adds a copy to the library, Export downloads it as a map file
// and Delete asks first. Import, or a map file dropped anywhere on the screen, adds one (CITY-007).
import { useEffect, useRef, useState } from 'react';
import { downloadMap, EXTENSION, idFor, readMap } from '@/features/editor/io';
import { copyOf, newMapId } from '@/features/editor/state';
import { thumbnail } from '@/render/preview';
import { maps } from '@/persist/maps';
import type { CustomCity } from '@/persist/types';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { cx } from '@/ui/cx';

export const when = (ms: number) =>
  new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

interface Props {
  onOpen: (map: CustomCity) => void;
  onPlay: (map: CustomCity) => void;
}

export function MapLibrary({ onOpen, onPlay }: Props) {
  const [list, setList] = useState<CustomCity[] | null>(null); // null while loading
  const [doomed, setDoomed] = useState<CustomCity | null>(null);
  const [said, setSaid] = useState(''); // what the last import added
  const [refused, setRefused] = useState<{ file: string; why: string[] } | null>(null);
  const [over, setOver] = useState(false); // a file is being dragged over the screen
  const file = useRef<HTMLInputElement>(null);
  const refresh = () => maps.list().then(setList);
  useEffect(() => void refresh(), []);

  const add = async (f: File) => {
    const r = await readMap(f);
    // A hostile file could name itself or its fields at any length; the dialog shows a readable start of each
    const short = (t: string) => (t.length > 120 ? `${t.slice(0, 120)}…` : t);
    if (!r.ok) return setRefused({ file: short(f.name), why: r.errors.slice(0, 5).map(short) });
    const config = { ...r.config, id: idFor(r.config, !!(await maps.get(r.config.id)), newMapId) };
    const at = Date.now();
    try {
      await maps.put({ v: 1, config, meta: { created: at, updated: at, thumbnail: thumbnail(config) } });
    } catch {
      return setRefused({ file: short(f.name), why: ["It couldn't be stored on this device."] });
    }
    setSaid(`Added ${config.name}`);
    await refresh();
  };
  // Dropped anywhere on the screen: the library is all of it there is to drop onto
  useEffect(() => {
    const files = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const dragover = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault(); // allows the drop
      setOver(true);
    };
    const dragleave = (e: DragEvent) => void (e.relatedTarget === null && setOver(false));
    const drop = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault(); // or the browser opens the file in place of the game
      setOver(false);
      const f = e.dataTransfer?.files[0];
      if (f) void add(f);
    };
    addEventListener('dragover', dragover);
    addEventListener('dragleave', dragleave);
    addEventListener('drop', drop);
    return () => {
      removeEventListener('dragover', dragover);
      removeEventListener('dragleave', dragleave);
      removeEventListener('drop', drop);
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- add only reads stores and setters
  }, []);

  const duplicate = async (m: CustomCity) => {
    const at = Date.now();
    await maps.put({ v: 1, config: copyOf(m.config), meta: { ...m.meta, created: at, updated: at } });
    await refresh();
  };
  const remove = async () => {
    if (doomed) await maps.delete(doomed.config.id);
    setDoomed(null);
    await refresh();
  };

  if (!list) return null;
  return (
    <section
      aria-labelledby="your-maps"
      className={cx(
        '-m-2 grid gap-2 rounded-lg border-2 border-transparent p-2',
        over && 'border-dashed border-accent',
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="your-maps" className="text-micro text-text-3 uppercase">
          Your maps
        </h2>
        <Button size="sm" variant="ghost" onClick={() => file.current?.click()}>
          Import
        </Button>
        <input
          ref={file}
          type="file"
          accept={`${EXTENSION},.json,application/json`}
          aria-label="Map file to import"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void add(f);
            e.target.value = ''; // the same file again is a new pick
          }}
        />
      </div>
      {!list.length && (
        <p className="text-sm text-text-2">
          Maps you save show up here. A map file can be imported, or dropped anywhere on this screen.
        </p>
      )}
      <p role="status" className="text-sm text-text-2 empty:hidden">
        {said}
      </p>
      <ul aria-label="Your maps" className="grid gap-2 empty:hidden">
        {list.map((m) => {
          const name = m.config.name;
          return (
            <li
              key={m.config.id}
              className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 rounded-lg border border-hairline bg-surface-1 p-2"
            >
              <img
                src={m.meta.thumbnail}
                alt=""
                width={320}
                height={200}
                className="row-span-2 aspect-[8/5] w-28 rounded-sm bg-land object-cover"
              />
              <div className="grid min-w-0 content-start">
                <h3 className="truncate font-display text-lg font-bold">{name}</h3>
                <p className="text-sm text-text-2">Changed {when(m.meta.updated)}</p>
              </div>
              <div className="flex flex-wrap gap-1">
                <Button size="sm" variant="primary" aria-label={`Open ${name}`} onClick={() => onOpen(m)}>
                  Open
                </Button>
                <Button size="sm" aria-label={`Play ${name}`} onClick={() => onPlay(m)}>
                  Play
                </Button>
                <Button size="sm" aria-label={`Duplicate ${name}`} onClick={() => void duplicate(m)}>
                  Duplicate
                </Button>
                <Button size="sm" aria-label={`Export ${name}`} onClick={() => downloadMap(m.config)}>
                  Export
                </Button>
                <Button size="sm" variant="ghost" aria-label={`Delete ${name}`} onClick={() => setDoomed(m)}>
                  Delete
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      <Dialog
        open={!!doomed}
        onClose={() => setDoomed(null)}
        size="sm"
        title={`Delete ${doomed?.config.name ?? 'this map'}?`}
        description="It can't be brought back."
        footer={
          <>
            <Button onClick={() => setDoomed(null)}>Cancel</Button>
            <Button variant="danger" onClick={() => void remove()}>
              Delete
            </Button>
          </>
        }
      />
      <Dialog
        open={!!refused}
        onClose={() => setRefused(null)}
        size="sm"
        title={`Can't add ${refused?.file ?? 'that file'}`}
        description={refused?.why[0]}
        footer={<Button onClick={() => setRefused(null)}>OK</Button>}
      >
        {refused && refused.why.length > 1 && (
          <ul className="grid list-disc gap-1 pl-5 text-sm text-text-2">
            {refused.why.slice(1).map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        )}
      </Dialog>
    </section>
  );
}
