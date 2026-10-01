import '@fontsource-variable/overpass';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@/styles/global.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/App';
import { installAudio } from '@/audio/engine';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { installTestHook } from '@/engine/test-hook';
import { registerWorker } from '@/app/offline';
import { load as loadSettings } from '@/persist/settings';

installTestHook();
installAudio();
registerWorker();

// Saved settings set the theme, motion and UI scale before the first paint. `?theme=daylight` overrides the theme
// in dev without saving it.
loadSettings();
const devTheme = import.meta.env.DEV ? new URLSearchParams(location.search).get('theme') : null;
if (devTheme) document.documentElement.dataset.theme = devTheme;

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing from index.html');

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary
      title="Linesmith crashed"
      body="The error details are in the browser console. Reloading starts it again from the menu."
      action="Reload"
      onReset={() => location.reload()}
    >
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
