// DESIGN-004: colours come only from src/styles/tokens.css. Fails on a hex colour literal in UI or renderer
// source (tests and comment lines excepted). Run by `npm run lint`.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIRS = ['src/app', 'src/ui', 'src/screens', 'src/render', 'src/features'];
const HEX = /(?<![\w&])#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b/i;
const bad = [];
for (const dir of DIRS.filter((d) => existsSync(d)))
  for (const file of readdirSync(dir, { recursive: true }))
    if (/\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
      readFileSync(join(dir, file), 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (HEX.test(line) && !/^\s*(\/\/|\/?\*)/.test(line))
            bad.push(`${join(dir, file)}:${i + 1}: ${line.trim()}`);
        });
if (bad.length) {
  console.error(`Hard-coded hex colours (use a token from src/styles/tokens.css):\n${bad.join('\n')}`);
  process.exit(1);
}
