import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import pkg from './package.json' with { type: 'json' };

/** A strict Content-Security-Policy on built pages (RELEASE-002). Not in dev, where React's refresh preamble is an
 *  inline script. The inline paint-before-CSS <style> in index.html is let through by its hash; nothing else inline
 *  is. The leaderboard server, if the build has one, is the only other origin. */
function csp(): Plugin {
  let api = '';
  return {
    name: 'linesmith:csp',
    apply: 'build',
    configResolved(c) {
      const url = c.env.VITE_LEADERBOARD_URL as string | undefined;
      api = url ? ` ${new URL(url).origin}` : '';
    },
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(
          (m) => ` 'sha256-${createHash('sha256').update(m[1]!).digest('base64')}'`,
        );
        const policy = [
          "default-src 'self'",
          `style-src 'self'${styles.join('')}`,
          "img-src 'self' data: blob:", // map thumbnails are data: URLs
          `connect-src 'self'${api}`,
          "object-src 'none'",
          "base-uri 'none'",
          "form-action 'self'",
        ].join('; ');
        const charset = /<meta charset[^>]*>/i;
        if (!charset.test(html))
          throw new Error('csp: index.html has no <meta charset> to put the policy after');
        return html.replace(
          charset,
          (m) => `${m}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`,
        );
      },
    },
  };
}

/** The file list public/sw.js keeps cached for offline play (RELEASE-005): everything built (less the .woff fallbacks
 *  Chrome never loads) and the public files an installed app needs. */
function swManifest(): Plugin {
  return {
    name: 'linesmith:sw-manifest',
    apply: 'build',
    applyToEnvironment: (env) => env.name === 'client',
    generateBundle(_, bundle) {
      const built = Object.keys(bundle).filter((f) => f !== 'index.html' && !f.endsWith('.woff'));
      const extra = [
        'manifest.webmanifest',
        'icons/icon-192.png',
        'icons/icon-512.png',
        'icons/maskable-512.png',
      ];
      const list = [...extra, ...built].map((f) => `/${f}`);
      this.emitFile({ type: 'asset', fileName: 'sw-manifest.json', source: JSON.stringify(list) });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), csp(), swManifest()],
  // Saves and replays record which build wrote them (persist/saves.ts).
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  resolve: {
    // Mirrors "paths" in tsconfig.json.
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts', 'server/**/*.test.ts'],
    // Vitest stubs CSS imports to '' by default; theme.test.ts reads the real tokens.
    css: { include: [/tokens\.css/] },
    // The golden-scenario procedure (src/sim/__scenarios__): UPDATE_GOLDEN=1 rewrites changed inline values.
    update: process.env.UPDATE_GOLDEN === '1' ? 'all' : false,
    // Under the module runner each read of an imported value goes through a getter, which a production bundle
    // doesn't have, so bench timings run a little high (D-103). The cost is the same every run, so runs still compare.
    benchmark: { suppressExportGetterWarnings: true },
  },
});
