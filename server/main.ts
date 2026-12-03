// The leaderboard server's Node entry (DAILY-004): `npm run server`. Built by Vite so it shares src/sim and the `@/`
// paths with the game. Settings: PORT (8787), LEADERBOARD_DB (a SQLite file; `:memory:` keeps nothing).
// ponytail: one process and one SQLite file; a hosted SQL store if one machine stops being enough
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createLeaderboard, MAX_BODY } from './leaderboard';

const port = Number(process.env.PORT ?? 8787);
const board = createLeaderboard(new DatabaseSync(process.env.LEADERBOARD_DB ?? 'leaderboard.sqlite'));

createServer(async (req, res) => {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const c of req as AsyncIterable<Uint8Array>) {
    size += c.length;
    if (size > MAX_BODY) {
      res.writeHead(400, { 'access-control-allow-origin': '*' }).end();
      return void req.destroy();
    }
    chunks.push(c);
  }
  const post = req.method === 'POST';
  const request = new Request(`http://localhost${req.url ?? '/'}`, {
    method: req.method ?? 'GET',
    ...(post && { body: Buffer.concat(chunks) }),
  });
  const r = await board.fetch(request, req.socket.remoteAddress ?? '');
  res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
}).listen(port, () => console.log(`Leaderboard listening on http://localhost:${port}`));
