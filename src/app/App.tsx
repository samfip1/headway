// The app frame (UI-005): which screen shows, history sync for the back button, and crash recovery per screen.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { CITIES } from '@/content/cities';
import { HOOK } from '@/engine/test-hook';
import { challengeFor } from '@/features/daily/generate';
import { dateOf } from '@/features/daily/seed';
import { type ChallengeLink, readSeedLink, type SeedLink } from '@/features/share/result';
import { CitySelect } from '@/screens/CitySelect';
import { GameScreen } from '@/screens/Game/GameScreen';
import { MainMenu } from '@/screens/MainMenu';
import { Placeholder } from '@/screens/Placeholder';
import { ReplayLibrary } from '@/screens/Replay/ReplayLibrary';
import { SharedMapCard } from '@/screens/SharedMapCard';
import { Stats } from '@/screens/Stats';
import { Achievements } from '@/screens/Achievements';
import { Button } from '@/ui/Button';
import { cx } from '@/ui/cx';
import { Dialog } from '@/ui/Dialog';
import { ErrorBoundary } from './ErrorBoundary';
import { leaving, NavContext, NO_VIEW_TRANSITIONS, routeFrom, transition, type Nav, type Route } from './nav';

/** The dev gallery exists in dev and test builds only; the constant lets the bundler drop it from production. */
const GALLERY = import.meta.env.DEV || import.meta.env.VITE_TEST_HOOK === '1';
const DevGallery = GALLERY ? lazy(() => import('@/screens/DevGallery')) : null;
/** The replay viewer, the City Creator and the Daily screen load when they're first opened (tech spec §15). */
const ReplayScreen = lazy(() => import('@/screens/Replay/ReplayScreen'));
const EditorScreen = lazy(() => import('@/screens/Editor/EditorScreen'));
const DailyScreen = lazy(() =>
  import('@/screens/Daily/DailyScreen').then((m) => ({ default: m.DailyScreen })),
);

/** Where the app opens: the restored history entry (reload), the dev gallery for `?dev=ui`, or the menu. */
function initialRoute(): Route {
  const restored = routeFrom(history.state);
  if (restored) return restored;
  const gallery = GALLERY && new URLSearchParams(location.search).get('dev') === 'ui';
  const route: Route = { screen: gallery ? 'devGallery' : 'menu' };
  history.replaceState(route, ''); // idempotent, so StrictMode's second call is harmless
  return route;
}

/** A seed link the page was opened with (UI-018), read once: StrictMode would see the cleaned URL second time round. */
const LINK = readSeedLink(location.search);

/** Asks before a seed link starts a game, or says the link was no good. Either way the link leaves the address bar,
 *  so a reload doesn't ask again. */
/** What a shared link's card says: the seed's city, or the challenge's day or week and what it asks. */
function linkText(link: SeedLink | ChallengeLink) {
  if (!('key' in link))
    return {
      title: `Play ${CITIES[link.city]!.name}?`,
      description:
        "Someone shared a game with you. You'll get the same stations, opening in the same order, as they did.",
    };
  const c = challengeFor(link.challenge, dateOf(link.challenge, link.key)!);
  const when =
    link.challenge === 'daily'
      ? `the daily for ${new Date(`${link.key}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', timeZone: 'UTC' })}`
      : `the weekly challenge for week ${Number(link.key.slice(6))}`;
  return {
    title: `Play ${when}?`,
    description: `Someone shared a challenge with you. ${CITIES[c.cityId]!.name}: ${c.text}`,
  };
}

function SeedLinkCard({ nav }: { nav: Nav }) {
  const [open, setOpen] = useState(true);
  const close = (play?: boolean) => {
    history.replaceState(history.state, '', location.pathname);
    setOpen(false);
    if (!play || !LINK || LINK === 'invalid') return;
    nav.navigate(
      'game',
      'key' in LINK ? { challenge: LINK.challenge, key: LINK.key } : { city: LINK.city, seed: LINK.seed },
    );
  };
  if (!LINK) return null;
  return LINK === 'invalid' ? (
    <Dialog
      open={open}
      onClose={() => close()}
      size="sm"
      title="This link doesn't open a game"
      description="It may have been cut short when it was copied. You can still pick a city from the menu."
      footer={
        <Button variant="primary" onClick={() => close()}>
          OK
        </Button>
      }
    />
  ) : (
    <Dialog
      open={open}
      onClose={() => close()}
      size="sm"
      {...linkText(LINK)}
      footer={
        <>
          <Button onClick={() => close()}>Not now</Button>
          <Button variant="primary" onClick={() => close(true)}>
            Play
          </Button>
        </>
      }
    />
  );
}

/** Test builds only: `__hw.crash()` makes the current screen throw while rendering, to test crash recovery. */
function CrashTrigger() {
  const [crashed, setCrashed] = useState(false);
  useEffect(() => {
    const hw = window.__hw;
    if (!hw) return;
    hw.crash = () => setCrashed(true);
    return () => void delete hw.crash;
  }, []);
  if (crashed) throw new Error('Crash triggered through the test hook');
  return null;
}

export function App() {
  const [route, setRoute] = useState(initialRoute);
  const shown = useRef(route);
  useEffect(() => void (shown.current = route), [route]);

  useEffect(() => {
    // Entries without a route (an in-page #anchor) aren't screen changes: stay put.
    const onPop = (e: PopStateEvent) => {
      const next = routeFrom(e.state);
      if (!next) return;
      if (leaving.ask) {
        history.pushState(shown.current, ''); // back where we were, while the screen asks
        leaving.ask();
        return;
      }
      transition(() => setRoute(next));
    };
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, []);

  const nav = useMemo<Nav>(
    () => ({
      route,
      navigate(screen, params) {
        const next: Route = params ? { screen, params } : { screen };
        if (JSON.stringify(next) !== JSON.stringify(route)) history.pushState(next, '');
        transition(() => setRoute(next));
      },
      back: () => history.back(),
    }),
    [route],
  );

  return (
    <NavContext value={nav}>
      <ErrorBoundary
        key={route.screen}
        title="This screen crashed"
        body="The error details are in the browser console. Going back to the menu usually fixes it."
        action="Return to menu"
        onReset={() => nav.navigate('menu')}
      >
        <main
          className={cx(
            // The map runs under notches and home bars; the game's HUD, the replay viewer's bars and the menu keep to
            // the safe areas themselves.
            'h-full',
            route.screen !== 'game' &&
              route.screen !== 'menu' &&
              route.screen !== 'editor' && // a full map too, under its own bars
              !(route.screen === 'replay' && route.params?.id !== undefined) && // the viewer is a full map too
              'p-safe',
            NO_VIEW_TRANSITIONS && 'animate-[fade-in_var(--dur-slow)_var(--ease-enter)]',
          )}
        >
          {route.screen === 'menu' ? (
            <MainMenu />
          ) : route.screen === 'citySelect' ? (
            <CitySelect />
          ) : route.screen === 'game' ? (
            <GameScreen />
          ) : route.screen === 'stats' ? (
            <Stats />
          ) : route.screen === 'achievements' ? (
            <Achievements />
          ) : route.screen === 'daily' ? (
            <Suspense>
              <DailyScreen />
            </Suspense>
          ) : route.screen === 'replay' ? (
            route.params?.id === undefined ? (
              <ReplayLibrary />
            ) : (
              <Suspense>
                <ReplayScreen key={route.params.id} />
              </Suspense>
            )
          ) : route.screen === 'editor' ? (
            <Suspense>
              <EditorScreen />
            </Suspense>
          ) : route.screen === 'devGallery' && DevGallery ? (
            <Suspense>
              <DevGallery />
            </Suspense>
          ) : (
            <Placeholder screen={route.screen} />
          )}
          {HOOK && <CrashTrigger />}
        </main>
      </ErrorBoundary>
      <SeedLinkCard nav={nav} />
      <SharedMapCard nav={nav} />
    </NavContext>
  );
}
