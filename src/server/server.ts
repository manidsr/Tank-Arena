import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { MAX_PLAYERS, HARD_PLAYER_LIMIT } from '../shared/config';
import { MAX_MESSAGE_BYTES } from '../shared/protocol';
import { runWorlds } from './rooms';
import { Game } from './game';

const PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist', 'public');
const STATIC: Record<string, [string, string]> = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/client.js': ['client.js', 'text/javascript; charset=utf-8'],
  '/specte': ['specte.html', 'text/html; charset=utf-8'],
  '/specte.js': ['specte.js', 'text/javascript; charset=utf-8'],
};
export interface RunningServer {
  http: Server; game: Game; teamGame: Game; survivalGame: Game; royaleGame:Game; port: number; close(): Promise<void>;
}

export async function startServer(opts: { port?: number; host?: string; game?: Game; teamGame?: Game; survivalGame?: Game; devCheats?: boolean; reconnectGraceMs?: number; playerLimit?:number } = {}): Promise<RunningServer> {
  const host = opts.host ?? '0.0.0.0';
  const requested=opts.playerLimit??Number(process.env.DIEP_MAX_PLAYERS??MAX_PLAYERS);
  const playerLimit=Number.isFinite(requested)?Math.max(2,Math.min(HARD_PLAYER_LIMIT,Math.floor(requested))):MAX_PLAYERS;
  const game = opts.game ?? new Game(undefined,undefined,'ffa',playerLimit);
  const teamGame = opts.teamGame ?? new Game(undefined, undefined, 'teams',playerLimit);
  const survivalGame = opts.survivalGame ?? new Game(undefined, 0, 'survival',playerLimit);
  const royaleGame = new Game(undefined,undefined,'royale',playerLimit);
  const worlds=[game,teamGame,survivalGame,royaleGame];
  if (teamGame.mode !== 'teams') throw new Error('teamGame must use Team Mode');
  if (survivalGame.mode !== 'survival') throw new Error('survivalGame must use Co-op Survival');
  const reconnectGraceMs = Math.max(0, Math.floor(opts.reconnectGraceMs ?? 45_000));
  const devCheatsEnabled = opts.devCheats ?? (process.env.DIEP_DEV_CHEATS === '1');
  let port = opts.port ?? 3000;

  const http = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const headers = { 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' };
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, headers).end(); return; }
    const path = (req.url ?? '/').split('?')[0];
    if (path === '/api/info') {
      res.writeHead(200, { ...headers, 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        port,
        players: worlds.reduce((n, world) => n + world.players.size, 0),
        ffaPlayers: game.players.size, teamPlayers: teamGame.players.size, survivalPlayers: survivalGame.players.size,royalePlayers:royaleGame.players.size,
        limits:{ffa:game.playerLimit,teams:teamGame.playerLimit,survival:survivalGame.playerLimit,royale:royaleGame.playerLimit},
      }));
      return;
    }
    if (path === '/api/specte') {
      const mode = new URL(req.url ?? '/', 'http://localhost').searchParams.get('mode') ?? 'ffa';
      const world = ({ ffa: game, teams: teamGame, survival: survivalGame, royale: royaleGame } as Record<string, Game>)[mode];
      if (!world) { res.writeHead(400, headers).end('Invalid mode'); return; }
      res.writeHead(200, { ...headers, 'Content-Type': 'application/json' });
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify(world.spectatorSnapshot()));
      return;
    }
    const entry = STATIC[path];
    if (!entry) { res.writeHead(404, headers).end('Not found'); return; }
    try {
      const body = await readFile(join(PUBLIC_DIR, entry[0]));
      res.writeHead(200, { ...headers, 'Content-Type': entry[1] }).end(req.method === 'HEAD' ? undefined : body);
    } catch {
      res.writeHead(503, headers).end('Client not built. Run: npm run build');
    }
  });

  const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: MAX_MESSAGE_BYTES, perMessageDeflate: false });
  const runtime = runWorlds(worlds, randomUUID, reconnectGraceMs, devCheatsEnabled);
  const alive = new WeakSet<WebSocket>();
  wss.on('connection', ws => {
    const client = runtime.accept(ws);
    if (!client) return;
    alive.add(ws);
    ws.on('pong', () => alive.add(ws));
    ws.on('message', (data, binary) => { if (!binary) client.message(data.toString()); });
    ws.on('close', client.close);
    ws.on('error', () => ws.terminate());
  });
  const ping = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.delete(ws)) ws.terminate();
      else ws.ping();
    }
  }, 15000);

  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(port, host, resolve);
  });
  const addr = http.address();
  if (addr && typeof addr === 'object') port = addr.port;

  return {
    http, game, teamGame, survivalGame, royaleGame, port,
    close: () => new Promise<void>((resolve) => {
      runtime.stop(); clearInterval(ping);
      wss.close(() => http.close(() => resolve()));
    }),
  };
}
