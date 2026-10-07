// Stand-in for screens that aren't built yet (UI-005).
import { useNav, type Screen } from '@/app/nav';
import { Button } from '@/ui/Button';

const NAMES: Record<Screen, string> = {
  menu: 'Menu',
  citySelect: 'Choose a city',
  game: 'Game',
  stats: 'Stats',
  achievements: 'Achievements',
  replay: 'Replays',
  daily: 'Daily',
  editor: 'Map editor',
  devGallery: 'Gallery',
};

export function Placeholder({ screen }: { screen: Screen }) {
  const { back } = useNav();
  return (
    <div className="flex h-full flex-col items-start gap-3 p-8">
      <p className="text-micro text-text-3 uppercase">Not built yet</p>
      <h1 className="font-display text-2xl font-bold">{NAMES[screen]}</h1>
      <Button onClick={back}>Back</Button>
    </div>
  );
}
