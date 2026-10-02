import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
const API = 8787; // the leaderboard server (DAILY-004), with nothing kept between runs
const CI = !!process.env.CI;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 2 : 0,
  reporter: CI ? 'github' : 'list',
  // Visual baselines (TEST-006): one folder, per platform since each OS draws text its own way. At CSS size, so a
  // phone's are no bigger than a desktop's, and 0.1 % of pixels may differ.
  snapshotPathTemplate: '{testDir}/__screenshots__/{arg}-{platform}{ext}',
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.001, animations: 'disabled', scale: 'css' } },
  use: {
    baseURL: `http://localhost:${PORT}`,
    reducedMotion: 'reduce', // no cross-fades or camera easing, so screenshots are deterministic
    trace: 'on-first-retry',
    // Specs read the canvas's pixels, and Chrome moves a canvas from the GPU to software after a few reads, which
    // antialiases every edge anew. Software from the start keeps reads comparable (D-138).
    launchOptions: { args: ['--disable-accelerated-2d-canvas'] },
    // The offline worker (RELEASE-005) would answer requests before page.route sees them. offline.spec.ts allows it.
    serviceWorkers: 'block',
  },
  // Google Chrome only, the installed one, nothing to download (D-138): on a desktop, and as a phone
  projects: [
    { name: 'chrome-desktop', use: { ...devices['Desktop Chrome'], channel: 'chrome' } },
    { name: 'chrome-phone', use: { ...devices['Pixel 7'], channel: 'chrome' } },
  ],
  // The test build has window.__hw, so it goes to its own folder and never ends up in dist/ (D-60). It skips
  // check-size.ts, which would refuse it for the hook (RELEASE-002).
  webServer: [
    {
      command: `npm run typecheck && npx vite build --outDir dist-e2e && npm run preview -- --outDir dist-e2e --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}`,
      env: { VITE_TEST_HOOK: '1', VITE_LEADERBOARD_URL: `http://localhost:${API}` },
      reuseExistingServer: !CI,
      timeout: 120_000,
    },
    {
      command: 'npm run server',
      url: `http://localhost:${API}/health`,
      env: { PORT: String(API), LEADERBOARD_DB: ':memory:' },
      reuseExistingServer: !CI,
      timeout: 120_000,
    },
  ],
});
