#!/usr/bin/env node
// Validates docs/tasks/*.md and regenerates docs/05-task-board.md.
// Usage: node scripts/backlog.mjs          → validate + write board
//        node scripts/backlog.mjs --check  → validate only (CI)
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tasksDir = join(root, 'docs', 'tasks');
const boardPath = join(root, 'docs', '05-task-board.md');

const REQUIRED = [
  'Objective',
  'Description',
  'Functional requirements',
  'Technical requirements',
  'Files and modules',
  'Implementation approach',
  'Testing requirements',
  'Acceptance criteria',
];
const STATUSES = ['Not Started', 'In Progress', 'Blocked', 'In Review', 'Completed'];
const REL_RANK = { MVP: 0, V1: 1, V2: 2 };
const BATCHES = [
  ['B0 · Research checks (human-led)', (t) => t.phase === 0],
  ['B1 · Project foundation', (t) => t.phase === 1],
  ['B2 · Engine core & map foundation', (t) => t.phase === 2],
  ['B3 · Route management', (t) => t.phase === 3],
  ['B4 · Train simulation', (t) => t.phase === 4],
  ['B5 · Passenger simulation', (t) => t.phase === 5],
  ['B6 · Complete game logic (→ M1)', (t) => t.phase === 6],
  ['B7 · Application UI (MVP)', (t) => t.phase === 7],
  ['B8 · MVP hardening & release (→ M2)', (t) => t.phase === 10 && t.release === 'MVP'],
  ['B9 · Metro Pulse', (t) => t.id.startsWith('PULSE-')],
  ['B10 · Transit Replay', (t) => t.id.startsWith('REPLAY-')],
  ['B11 · Daily Dispatch & modes', (t) => t.phase === 8 && /^(DAILY|MODE)-/.test(t.id)],
  ['B12 · Commute Tides (epic feature)', (t) => t.id.startsWith('TIDES-')],
  ['B13 · Sound, cities & meta', (t) => t.phase === 8 && /^(SOUND|MAP|PROG|UI)-/.test(t.id)],
  ['B14 · V1 accessibility', (t) => t.phase === 8 && t.id.startsWith('A11Y-')],
  ['B15 · V1 polish & release (→ M3)', (t) => t.phase === 10 && t.release === 'V1'],
  ['B16 · City Creator & sharing (→ M4)', (t) => t.phase === 9 && t.priority !== 'P3'],
  ['B17 · Future / backend-gated', (t) => t.phase === 9 && t.priority === 'P3'],
];

const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s/g, '-');
const errors = [];
const err = (m) => errors.push(m);

// ---- parse ----
const tasks = [];
for (const file of readdirSync(tasksDir)
  .filter((f) => /^phase-\d+.*\.md$/.test(f))
  .sort()) {
  const filePhase = Number(file.match(/^phase-(\d+)/)[1]);
  const text = readFileSync(join(tasksDir, file), 'utf8');
  for (const chunk of text.split(/^### /m).slice(1)) {
    const head = chunk.match(/^([A-Z0-9]+-\d{3}): (.+)$/m);
    if (!head) continue;
    const [, id, title] = head;
    const get = (re) => chunk.match(re)?.[1]?.trim();
    const t = {
      id,
      title: title.trim(),
      file,
      anchor: slug(`${id}: ${title.trim()}`),
      phase: Number(get(/\*\*Phase:\*\*\s*(\d+)/)),
      category: get(/\*\*Category:\*\*\s*([^·\n]+)/),
      release: get(/\*\*Release:\*\*\s*(MVP|V1|V2)\b/),
      priority: get(/\*\*Priority:\*\*\s*(P[0-3])\b/),
      complexity: get(/\*\*Complexity:\*\*\s*(Small|Medium|Large)\b/),
      effort: Number(get(/\*\*Effort:\*\*\s*([\d.]+)\s*h/)),
      status: get(/\*\*Status:\*\*\s*([A-Za-z ]+?)\s*$/m),
      blockedBy: get(/\*\*Blocked by:\*\*\s*(.+)/),
      deps: (get(/\*\*Dependencies:\*\*\s*(.+)/) ?? '').match(/[A-Z0-9]+-\d{3}/g) ?? [],
    };
    for (const k of ['phase', 'category', 'release', 'priority', 'complexity', 'effort', 'status'])
      if (t[k] === undefined || Number.isNaN(t[k])) err(`${id}: missing or invalid ${k}`);
    if (t.phase !== filePhase) err(`${id}: phase ${t.phase} but lives in ${file}`);
    if (t.status && !STATUSES.includes(t.status)) err(`${id}: unknown status "${t.status}"`);
    if (t.status === 'Blocked' && !t.blockedBy) err(`${id}: Blocked without a "**Blocked by:**" reason`);
    for (const s of REQUIRED) if (!chunk.includes(`**${s}:**`)) err(`${id}: missing section "${s}"`);
    tasks.push(t);
  }
}

// ---- validate graph ----
const byId = new Map();
for (const t of tasks) {
  if (byId.has(t.id)) err(`duplicate id ${t.id}`);
  else byId.set(t.id, t);
}
for (const t of tasks)
  for (const d of t.deps) {
    const dt = byId.get(d);
    if (!dt) {
      err(`${t.id}: unknown dependency ${d}`);
      continue;
    }
    if (d === t.id) err(`${t.id}: depends on itself`);
    if (dt.phase > t.phase) err(`${t.id} (phase ${t.phase}) depends on later-phase ${d} (phase ${dt.phase})`);
    if (REL_RANK[dt.release] > REL_RANK[t.release])
      err(`${t.id} (${t.release}) depends on ${d} (${dt.release}) — scope leak`);
    if (t.status === 'Completed' && dt.status !== 'Completed')
      err(`${t.id} is Completed but dependency ${d} is ${dt.status}`);
  }
// cycles + topological order (Kahn, stable by file order)
const indeg = new Map(tasks.map((t) => [t.id, t.deps.filter((d) => byId.has(d)).length]));
const kids = new Map(tasks.map((t) => [t.id, []]));
for (const t of tasks) for (const d of t.deps) if (byId.has(d)) kids.get(d).push(t.id);
const order = [];
const ready = tasks.filter((t) => indeg.get(t.id) === 0).map((t) => t.id);
while (ready.length) {
  const id = ready.shift();
  order.push(id);
  for (const k of kids.get(id)) {
    indeg.set(k, indeg.get(k) - 1);
    if (indeg.get(k) === 0) ready.push(k);
  }
}
if (order.length !== tasks.length) {
  // walk deps among the unsorted tasks until one repeats → that loop is a cycle
  const left = new Set(tasks.map((t) => t.id).filter((id) => !order.includes(id)));
  const path = [];
  let cur = [...left][0];
  while (!path.includes(cur)) {
    path.push(cur);
    cur = byId.get(cur).deps.find((d) => left.has(d));
  }
  err(`dependency cycle: ${[...path.slice(path.indexOf(cur)), cur].join(' → ')} (blocks ${left.size} tasks)`);
}
for (const t of tasks) if (!BATCHES.some(([, f]) => f(t))) err(`${t.id}: not covered by any execution batch`);

if (errors.length) {
  console.error(`✗ backlog invalid (${errors.length}):\n  ` + errors.join('\n  '));
  process.exit(1);
}
console.log(
  `✓ ${tasks.length} tasks valid — unique ids, deps resolved, no cycles, scope & phase order respected`,
);
if (process.argv.includes('--check')) process.exit(0);

// ---- derive ----
const link = (id) => `[${id}](tasks/${byId.get(id).file}#${byId.get(id).anchor})`;
const level = new Map();
for (const id of order) level.set(id, Math.max(-1, ...byId.get(id).deps.map((d) => level.get(d))) + 1);
function criticalPath(filter) {
  const dist = new Map(),
    prev = new Map();
  for (const id of order) {
    const t = byId.get(id);
    if (!filter(t)) continue;
    let best = 0,
      bp = null;
    for (const d of t.deps)
      if (dist.has(d) && dist.get(d) > best) {
        best = dist.get(d);
        bp = d;
      }
    dist.set(id, best + t.effort);
    prev.set(id, bp);
  }
  let end = null;
  for (const [id, v] of dist) if (!end || v > dist.get(end)) end = id;
  const path = [];
  for (let c = end; c; c = prev.get(c)) path.unshift(c);
  return { path, total: dist.get(end) };
}
const sum = (arr) => arr.reduce((a, t) => a + t.effort, 0);
const count = (arr, k) => Object.entries(arr.reduce((m, t) => ((m[t[k]] = (m[t[k]] ?? 0) + 1), m), {}));
const table = (rows) => [
  '| Task ID | Title | Phase | Release | Priority | Complexity | Effort | Dependencies | Status |',
  '|---|---|---|---|---|---|---|---|---|',
  ...rows.map(
    (t) =>
      `| ${link(t.id)} | ${t.title} | ${t.phase} | ${t.release} | ${t.priority} | ${t.complexity} | ${t.effort} h | ${t.deps.join(', ') || '—'} | ${t.status}${t.blockedBy ? ` — ${t.blockedBy}` : ''} |`,
  ),
];
const sorted = order
  .map((id) => byId.get(id))
  .sort((a, b) => a.phase - b.phase || order.indexOf(a.id) - order.indexOf(b.id));

const out = [];
const P = (...l) => out.push(...l);
P(
  '# 05 — Implementation Task Board',
  '',
  '> **Generated by `node scripts/backlog.mjs` — do not edit by hand.** The task specs in [tasks/](tasks/) are the source of truth: edit a task there (status, deps, fields) and re-run the script. CI runs `--check`. Execution protocol: [07-agent-protocol](07-agent-protocol.md).',
  '',
);

P('## Summary', '', '| Release | Tasks | Effort (ideal h) | Completed |', '|---|---|---|---|');
for (const r of ['MVP', 'V1', 'V2']) {
  const ts = tasks.filter((t) => t.release === r);
  P(`| ${r} | ${ts.length} | ${sum(ts)} | ${ts.filter((t) => t.status === 'Completed').length} |`);
}
P(
  `| **Total** | **${tasks.length}** | **${sum(tasks)}** | **${tasks.filter((t) => t.status === 'Completed').length}** |`,
  '',
);
P(
  'Priority mix: ' +
    count(tasks, 'priority')
      .sort()
      .map(([k, v]) => `${k} ×${v}`)
      .join(' · ') +
    '  ',
  'Complexity mix: ' +
    count(tasks, 'complexity')
      .map(([k, v]) => `${k} ×${v}`)
      .join(' · ') +
    '  ',
  'Status: ' +
    count(tasks, 'status')
      .map(([k, v]) => `${k} ×${v}`)
      .join(' · '),
  '',
);
P('Effort is in **ideal engineering hours** for planning only. It is not a delivery promise.', '');

P('## Recommended first task', '');
const first = sorted.find(
  (t) => t.phase > 0 && t.deps.length === 0 && t.priority === 'P0' && t.status !== 'Completed',
);
P(
  first
    ? `**${link(first.id)} — ${first.title}.** It has no dependencies, and every other implementation task depends on it directly or indirectly. Phase 0 tasks (DESIGN-001..003) are human-led and can run in parallel; none of them blocks code.`
    : 'All root tasks are complete. Pick the earliest eligible task from the batches below.',
  '',
);

P('## Category → ID prefix', '', '| Prefix | Category (brief §20.2) |', '|---|---|');
for (const [p, c] of [
  ['SETUP', '1 Project Setup and Configuration'],
  ['DESIGN', '2 Product Research and Design System'],
  ['UI', '3 UI/UX Implementation'],
  ['CANVAS, INPUT', '4 Canvas Rendering Engine (INPUT = pointer/keyboard input on the canvas)'],
  ['MAP', '5 Map Generation'],
  ['STATION', '6 Station System'],
  ['LINE', '7 Metro Line Management'],
  ['NET', '8 Network Connectivity'],
  ['TRAIN', '9 Train Simulation'],
  ['PASS', '10 Passenger Simulation'],
  ['ROUTE', '11 Passenger Routing and Pathfinding'],
  ['RES', '12 Resource Management'],
  ['PROG', '13 Game Progression and Scoring'],
  ['MODE', '14 Game Modes'],
  ['PULSE', '15 Metro Pulse'],
  ['REPLAY', '16 Transit Replay'],
  ['DAILY', '17 Daily Dispatch'],
  ['CITY', '18 City Creator'],
  ['TIDES', '19 Additional Epic Feature (Commute Tides)'],
  ['PERSIST', '20 Persistence and Save System'],
  ['SOUND', '21 Sound Design'],
  ['TEST', '22 Testing and Quality Assurance'],
  ['A11Y', '23 Accessibility'],
  ['PERF', '24 Performance Optimization'],
  ['RELEASE', '25 Final Polish and Deployment'],
  ['CORE', '*Added:* Game Engine Core — brief §9 "Game Engine" had no §20.2 category (decision D-10)'],
])
  P(`| ${p} | ${c} |`);
P('');

P('## Critical path', '');
for (const [name, f] of [
  ['MVP (→ M2)', (t) => t.release === 'MVP'],
  ['Whole project', () => true],
]) {
  const { path, total } = criticalPath(f);
  P(
    `**${name}: ${total} h across ${path.length} tasks.** These must be done strictly in sequence; everything else can be scheduled around them.`,
    '',
    path.map((id) => `${id} (${byId.get(id).effort}h)`).join(' → '),
    '',
  );
}

P('## Phase dependency graph (derived from task dependencies)', '', '```mermaid', 'flowchart LR');
const pEdges = new Set();
for (const t of tasks)
  for (const d of t.deps) {
    const dp = byId.get(d).phase;
    if (dp !== t.phase) pEdges.add(`  P${dp} --> P${t.phase}`);
  }
P(...[...pEdges].sort(), '```', '');

P(
  '## Execution batches',
  '',
  'Inside each batch, tasks in the same **wave** have no dependencies on each other and can be built in parallel. A wave can start only when all earlier waves in its batch, and every dependency outside the batch, are completed.',
  '',
);
const assigned = new Set();
for (const [name, f] of BATCHES) {
  const ts = sorted.filter((t) => !assigned.has(t.id) && f(t));
  ts.forEach((t) => assigned.add(t.id));
  if (!ts.length) continue;
  const inB = new Set(ts.map((t) => t.id));
  const lv = new Map();
  for (const id of order)
    if (inB.has(id))
      lv.set(
        id,
        Math.max(
          -1,
          ...byId
            .get(id)
            .deps.filter((d) => inB.has(d))
            .map((d) => lv.get(d)),
        ) + 1,
      );
  const waves = [...new Set(lv.values())].sort((a, b) => a - b);
  P(`### ${name} — ${ts.length} tasks, ${sum(ts)} h`, '');
  for (const w of waves)
    P(
      `- **Wave ${w + 1}:** ` +
        ts
          .filter((t) => lv.get(t.id) === w)
          .map((t) => `${link(t.id)} ${t.title}`)
          .join(' · '),
    );
  const ext = [...new Set(ts.flatMap((t) => t.deps).filter((d) => !inB.has(d)))];
  P('', ext.length ? `*Needs from earlier batches:* ${ext.join(', ')}` : '*No external dependencies.*', '');
  P('```mermaid', 'flowchart LR');
  for (const t of ts) P(`  ${t.id.replace('-', '_')}["${t.id}"]`);
  for (const t of ts)
    for (const d of t.deps) if (inB.has(d)) P(`  ${d.replace('-', '_')} --> ${t.id.replace('-', '_')}`);
  P('```', '');
}

P(
  '## Global parallel waves',
  '',
  'Tasks in the same wave are independent of each other and can be developed in parallel once every earlier wave they depend on is complete. Tasks in **wave 1** need no earlier implementation; every other task does (see the Dependencies column).',
  '',
);
const maxL = Math.max(...level.values());
for (let l = 0; l <= maxL; l++)
  P(
    `- **Wave ${l + 1}:** ` +
      sorted
        .filter((t) => level.get(t.id) === l)
        .map((t) => t.id)
        .join(', '),
  );
P('');

P('## Complete task board', '', ...table(sorted), '');
for (const r of ['MVP', 'V1', 'V2']) {
  const ts = sorted.filter((t) => t.release === r);
  P(`## ${r} backlog — ${ts.length} tasks, ${sum(ts)} h`, '', ...table(ts), '');
}

writeFileSync(boardPath, out.join('\n'));
console.log(`✓ wrote ${boardPath.replace(root + '/', '')}`);
