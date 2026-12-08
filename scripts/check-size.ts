// Production build checks (RELEASE-002), run at the end of `npm run build`: the JS that index.html loads up front
// stays within budget, and the test hook (`window.__hw`) never ships. `node scripts/check-size.ts [dir]`, dist/ by default.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const BUDGET = 180_000; // bytes of gzip, the kB Vite prints

const dir = process.argv[2] ?? 'dist';
const html = readFileSync(join(dir, 'index.html'), 'utf8');
const main = [...html.matchAll(/(?:src|href)="[^"]*?(assets\/[^"]+\.js)"/g)].map((m) => m[1]!);
const size = main.reduce((n, f) => n + gzipSync(readFileSync(join(dir, f))).length, 0);
const hooked = readdirSync(join(dir, 'assets')).filter(
  (f) => f.endsWith('.js') && readFileSync(join(dir, 'assets', f), 'utf8').includes('__hw'),
);

console.log(`main JS: ${(size / 1000).toFixed(1)} kB gzip, budget ${BUDGET / 1000} kB (${main.join(', ')})`);
if (!main.length) console.error('No scripts found in index.html');
if (size > BUDGET) console.error('Over budget: split something out with a lazy import');
if (hooked.length) console.error(`The test hook is in the build: ${hooked.join(', ')}`);
if (!main.length || size > BUDGET || hooked.length) process.exit(1);
