// The card a map link opens on (CITY-008): a picture of the map, its name and what kind of game it is, with Play and
// Save to library. Nothing starts by itself. A link that doesn't hold a playable map says so. Everything shown from a
// link is text or a picture drawn here from the checked map, so nothing in it can run.
import { useEffect, useState } from 'react';
import type { Nav } from '@/app/nav';
import { idFor } from '@/features/editor/io';
import { newMapId } from '@/features/editor/state';
import { decodeShare, type Opened, PREFIX, toPlay } from '@/features/share/link';
import { maps } from '@/persist/maps';
import { thumbnail } from '@/render/preview';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';

const linkIn = (hash: string) => (hash.startsWith(PREFIX) ? hash : null);
/** Read once at load: StrictMode would see the cleaned address the second time round. */
const AT_LOAD = linkIn(location.hash);

export function SharedMapCard({ nav }: { nav: Nav }) {
  const [hash, setHash] = useState(AT_LOAD);
  const [opened, setOpened] = useState<{ hash: string; result: Opened; picture: string } | null>(null);
  // A link pasted into this tab's address bar changes only the hash: no reload, so listen for it
  useEffect(() => {
    const onHash = () => setHash(linkIn(location.hash));
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    if (!hash) return;
    let live = true;
    void decodeShare(hash).then(
      (result) => live && setOpened({ hash, result, picture: result.ok ? thumbnail(result.map.config) : '' }),
    );
    return () => void (live = false);
  }, [hash]);

  // The link leaves the address bar, so a reload doesn't ask again
  const close = () => {
    history.replaceState(history.state, '', location.pathname + location.search);
    setHash(null);
  };
  const play = (map: typeof toPlay.map) => {
    toPlay.map = map;
    close();
    nav.navigate('game', { shared: 1 });
  };
  const keep = async (map: NonNullable<typeof toPlay.map>, picture: string) => {
    const config = { ...map.config, id: idFor(map.config, !!(await maps.get(map.config.id)), newMapId) };
    const at = Date.now();
    try {
      await maps.put({ v: 1, config, meta: { created: at, updated: at, thumbnail: picture } });
    } catch {
      const error = "It couldn't be stored on this device.";
      return setOpened({ hash: hash!, result: { ok: false, error }, picture: '' });
    }
    close();
    nav.navigate('editor'); // its first screen lists the map
  };

  const shown = !!hash && opened?.hash === hash; // until a new link is read, not the last one's card
  const r = opened?.result;
  if (!r) return null;
  if (!r.ok)
    return (
      <Dialog
        open={shown}
        onClose={close}
        size="sm"
        title="This link doesn't open a map"
        description={r.error}
        footer={
          <Button variant="primary" onClick={close}>
            OK
          </Button>
        }
      />
    );
  const { config, seed } = r.map;
  return (
    <Dialog
      open={shown}
      onClose={close}
      size="sm"
      title={`Play ${config.name}?`}
      description={config.tagline ?? 'Someone made this map and shared it with you.'}
      footer={
        <>
          <Button onClick={close}>Not now</Button>
          <Button onClick={() => void keep(r.map, opened.picture)}>Save to library</Button>
          <Button variant="primary" onClick={() => play(r.map)}>
            Play
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <img
          src={opened.picture}
          alt={`Map of ${config.name}`}
          width={320}
          height={200}
          className="aspect-[8/5] w-full rounded-sm bg-land"
        />
        <p className="text-sm text-text-2">
          {[
            config.stations ? 'Its stations are placed by hand.' : 'Its stations appear as the city grows.',
            `Up to ${config.maxLines} lines.`,
            seed !== undefined && "You'll start on the same stations as the person who shared it.",
          ]
            .filter(Boolean)
            .join(' ')}
        </p>
      </div>
    </Dialog>
  );
}
