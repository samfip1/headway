// Offline play and updates (RELEASE-005). Built pages register public/sw.js, which keeps the build's files cached.
// sw-manifest.json lists those files, so a page whose own script isn't on the server's list is an older version.
// The menu then offers a reload; a game in progress is never interrupted.

export function registerWorker() {
  // Without it the game still runs, just not offline
  if (import.meta.env.PROD && 'serviceWorker' in navigator)
    navigator.serviceWorker.register('/sw.js').catch(() => {});
}

/** True when the server has a newer build than the one running. Offline it can't tell, and says no. */
export async function newVersionReady() {
  if (!import.meta.env.PROD || !navigator.onLine) return false;
  try {
    const res = await fetch('/sw-manifest.json', { cache: 'no-store' });
    return !((await res.json()) as string[]).includes(new URL(import.meta.url).pathname);
  } catch {
    return false;
  }
}
