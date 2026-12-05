import { randomInt } from 'node:crypto';
import { ARENA_SIZE, SERVER_TICK_HZ } from '../shared/config';
import { parseClientMessage, type GameMode, type ServerMessage } from '../shared/protocol';
import { Game } from './game';

export interface RoomSocket {
  readonly readyState: number;
  readonly bufferedAmount: number;
  send(text: string): void;
  terminate(): void;
}

const MAX_MSGS_PER_SEC = 90;
const KILL_MSGS_PER_SEC = 600;
const SNAPSHOT_BACKLOG=128*1024;
const MAX_BACKLOG=1024*1024;
const MAX_STALL_MS=10000;

interface Conn {
  ws: RoomSocket; playerId: number | null; game: Game | null; mode: GameMode | null;
  count: number; windowStart: number; sessionToken: string | null;
  stalledSince:number; lobby?: Lobby;
}
interface LobbySeat {
  id:number; token:string; name:string; ready:boolean; owner:Conn | null; expires:number;
}
interface Lobby {
  code:string; title:string; mode:GameMode; limit:number; seats:LobbySeat[]; revision:number; nextId:number; readySince:number; countdown:number;
}
interface ResumeSession {
  game: Game; playerId: number; owner: Conn | null; expiresAt: number;
}

export function runWorlds(worlds: Game[], randomUUID: () => string, reconnectGraceMs = 45000, devCheatsEnabled = false, privateRoomLimit = 16) {
  const publicWorlds = [...worlds];
  const privateRooms = new Map<string, Game>();
  const lobbies = new Map<string, Lobby>();
  const roomInfo = new Map<Game, { code: string; title: string }>();
  const connectionLimit = publicWorlds.reduce((sum, w) => sum + w.playerLimit, 0) + 32;
  const conns = new Set<Conn>();
  const resumeSessions = new Map<string, ResumeSession>();
  let devCheatOwnerSession: string | null = null;
  const send = (ws: RoomSocket, m: ServerMessage) => { if(ws.readyState!==1)return;if(ws.bufferedAmount>MAX_BACKLOG){ws.terminate();return;}ws.send(JSON.stringify(m)); };

  function readyCountdown(lobby:Lobby) {
    const ready = lobby.seats.length > 0 && lobby.seats.every(member => member.ready && member.owner?.ws.readyState === 1) &&
      (lobby.mode !== 'royale' || lobby.seats.length >= 2);
    if (!ready) { lobby.readySince = 0; return 0; }
    if (!lobby.readySince) lobby.readySince = Date.now();
    return Math.max(0, 5 - Math.floor((Date.now() - lobby.readySince) / 1000));
  }

  function broadcastLobby(lobby:Lobby) {
    lobby.countdown = readyCountdown(lobby);
    const players = lobby.seats.map(s => ({id:s.id, name:s.name, ready:s.ready, connected:!!s.owner}));
    for (const seat of lobby.seats) {
      if (seat.owner) send(seat.owner.ws, {t:'lobby', revision:lobby.revision, title:lobby.title, code:lobby.code, mode:lobby.mode, countdown:lobby.countdown,
        limit:lobby.limit, maxLimit:publicWorlds[0].playerLimit, self:seat.id, host:lobby.seats[0].id,
        resumeToken:seat.token, players});
    }
  }

  function startMatch(lobby:Lobby) {
    const game = new Game(undefined, lobby.mode === 'survival' ? 0 : undefined, lobby.mode, lobby.limit);
    worlds.push(game);
    privateRooms.set(lobby.code,game);
    roomInfo.set(game,{code:lobby.code,title:lobby.title});
    lobbies.delete(lobby.code);
    for (const member of lobby.seats) {
      member.owner!.lobby = undefined;
      admit(member.owner!, game, member.name, member.token);
    }
  }

  function removeSeat(lobby:Lobby, seat:LobbySeat) {
    lobby.seats.splice(lobby.seats.indexOf(seat), 1);
    if (seat.owner) { seat.owner.lobby = undefined; seat.owner.sessionToken = null; }
    if (!lobby.seats.length) lobbies.delete(lobby.code);
    else broadcastLobby(lobby);
  }

  function admit(c:Conn, game:Game, name:string, token:string) {
    const player = game.addPlayer(name);
    if (!player) { send(c.ws,{t:'err',msg:game.mode === 'royale' ? 'Round in progress or room full. Try again after the round.' : 'Room is full'}); return; }
    c.game = game; c.playerId = player.id; c.mode = game.mode; c.sessionToken = token;
    resumeSessions.set(token, {game, playerId:player.id, owner:c, expiresAt:0});
    if (devCheatsEnabled && devCheatOwnerSession == null) devCheatOwnerSession = token;
    send(c.ws,{t:'welcome', id:player.id, arena:ARENA_SIZE, hz:SERVER_TICK_HZ,
      devCheats:devCheatsEnabled && devCheatOwnerSession === token, room:roomInfo.get(game), mode:game.mode, resumeToken:token});
  }

  function accept(ws: RoomSocket) {
    const c: Conn = { ws, playerId: null, game: null, mode: null, count: 0, windowStart: Date.now(), sessionToken: null,stalledSince:0 };
    if(conns.size>=connectionLimit){ws.terminate();return;}
    conns.add(c);
    function message(data: string) {
      const now = Date.now();
      if (now - c.windowStart >= 1000) { c.windowStart = now; c.count = 0; }
      c.count++;
      if (c.count > KILL_MSGS_PER_SEC) { ws.terminate(); return; }
      if (c.count > MAX_MSGS_PER_SEC) return;
      const m = parseClientMessage(data.toString());
      if (!m) return;
      if (c.lobby) {
        const lobby = c.lobby;
        const seat = lobby.seats.find(member => member.owner === c)!;
        if (m.t === 'leave') { removeSeat(lobby,seat); return; }
        if (m.t === 'ready') {
          if (lobby.revision === m.revision && seat.ready !== m.value) { seat.ready = m.value; broadcastLobby(lobby); }
          return;
        }
        if (m.t !== 'settings' && m.t !== 'start') return;
        if (lobby.seats[0] !== seat) { send(ws,{t:'err',msg:'Only the host can do that'}); return; }
        if (m.t === 'settings') {
          if (m.limit < lobby.seats.length || m.limit > publicWorlds[0].playerLimit) {
            send(ws,{t:'err',msg:'Choose a limit that fits the roster and server capacity'}); return;
          }
          if (lobby.mode !== m.mode || lobby.limit !== m.limit) {
            lobby.revision++; lobby.mode = m.mode; lobby.limit = m.limit;
            for (const member of lobby.seats) member.ready = false;
          }
          broadcastLobby(lobby); return;
        }
        return;
      }
      let activeGame = c.game;
      let p = activeGame && c.playerId != null ? activeGame.players.get(c.playerId) : undefined;
      if (m.t === 'join' && publicWorlds.length === 1 && !m.create && !m.code) m.mode = publicWorlds[0].mode;
      if(m.t==='join'&&p&&!p.alive&&!roomInfo.has(activeGame!)&&m.mode&&m.mode!==c.mode){activeGame?.removePlayer(p.id);if(c.sessionToken){resumeSessions.delete(c.sessionToken);if(devCheatOwnerSession===c.sessionToken)devCheatOwnerSession=null;}c.game=null;c.mode=null;c.playerId=null;c.sessionToken=null;activeGame=null;p=undefined;delete m.resumeToken;}
      switch (m.t) {
        case 'leave':
          if (c.playerId !== null) c.game?.removePlayer(c.playerId);
          if (c.sessionToken) resumeSessions.delete(c.sessionToken);
          if (devCheatOwnerSession === c.sessionToken) devCheatOwnerSession = null;
          c.game = null; c.playerId = null; c.mode = null; c.sessionToken = null;
          break;
        case 'join':
          if (!activeGame) {
            if (m.resumeToken) {
              const waiting = m.code && lobbies.get(m.code);
              if (waiting) {
                const seat = waiting.seats.find(member => member.token === m.resumeToken);
                if (seat && (seat.owner || seat.expires > now)) {
                  if (seat.owner) { seat.owner.lobby = undefined; seat.owner.sessionToken = null; seat.owner.ws.terminate(); }
                  seat.owner = c; seat.expires = 0; seat.ready = false;
                  c.lobby = waiting; c.sessionToken = seat.token;
                  broadcastLobby(waiting); return;
                }
              }
              const session = resumeSessions.get(m.resumeToken);
              if (!session || (!session.owner && session.expiresAt <= Date.now())) {
                if (session && !session.owner) {
                  session.game.removePlayer(session.playerId);
                  resumeSessions.delete(m.resumeToken);
                  if (devCheatOwnerSession === m.resumeToken) devCheatOwnerSession = null;
                }
                send(ws, { t: 'err', msg: 'Reconnect session expired. Joining a new tank is available.' });
                return;
              }
              if (m.code !== roomInfo.get(session.game)?.code) {
                send(ws, { t: 'err', msg: 'Reconnect room mismatch' });
                return;
              }
              const resumedPlayer = session.game.players.get(session.playerId);
              if (!resumedPlayer) {
                resumeSessions.delete(m.resumeToken);
                send(ws, { t: 'err', msg: 'Reconnect session is no longer available.' });
                return;
              }
              if(session.game.mode==='royale'&&!resumedPlayer.alive&&session.game.royalePhase!=='lobby'){send(ws,{t:'err',msg:'You were eliminated. Wait for the next round.'});return;}
              if (session.owner && session.owner !== c) {
                const previous = session.owner;
                previous.playerId = null; previous.game = null; previous.mode = null; previous.sessionToken = null;
                previous.ws.terminate();
              }
              session.owner = c;
              session.expiresAt = 0;
              c.playerId = session.playerId;
              c.game = session.game;
              c.mode = session.game.mode;
              c.sessionToken = m.resumeToken;
              session.game.resumePlayer(session.playerId);
              if (!resumedPlayer.alive) session.game.respawn(session.playerId);
              send(ws, {
                t: 'welcome', id: session.playerId, arena: ARENA_SIZE, hz: SERVER_TICK_HZ,
                devCheats: devCheatsEnabled && devCheatOwnerSession === m.resumeToken,
                room: roomInfo.get(session.game), mode: session.game.mode, resumeToken: m.resumeToken,
              });
              return;
            }

            const mode: GameMode = m.mode ?? 'ffa';
            if (m.create || m.code) {
              let lobby = m.code ? lobbies.get(m.code) : undefined;
              if (m.create) {
                if (lobbies.size + privateRooms.size >= privateRoomLimit) { send(ws,{t:'err',msg:'Private room limit reached'}); return; }
                if (m.create.limit > publicWorlds[0].playerLimit) { send(ws,{t:'err',msg:'Player limit exceeds server capacity'}); return; }
                let code:string;
                do { code = String(randomInt(1000, 10000)); } while (privateRooms.has(code) || lobbies.has(code));
                lobby = {code, title:m.create.title, mode, limit:m.create.limit, seats:[], revision:0, nextId:1, readySince:0, countdown:0};
                lobbies.set(code,lobby);
              }
              if (!lobby) { send(ws,{t:'err',msg:m.code && privateRooms.has(m.code) ? 'Match already started' : 'Room not found'}); return; }
              if (lobby.seats.length >= lobby.limit) { send(ws,{t:'err',msg:'Room is full'}); return; }
              c.lobby = lobby; c.sessionToken = randomUUID();
              lobby.seats.push({id:lobby.nextId++, token:c.sessionToken, name:m.name, ready:false, owner:c, expires:0});
              broadcastLobby(lobby);
            } else {
              const game = publicWorlds.find(world => world.mode === mode);
              if (game) admit(c,game,m.name,randomUUID());
            }
          } else if (p && !p.alive) {
            if(activeGame.mode==='royale'&&activeGame.royalePhase!=='lobby'){send(ws,{t:'err',msg:'Round in progress. Wait for the next round.'});return;}
            activeGame.respawn(p.id, m.name);
            send(ws, {
              t: 'welcome', id: p.id, arena: ARENA_SIZE, hz: SERVER_TICK_HZ,
              devCheats: devCheatsEnabled && devCheatOwnerSession === c.sessionToken,
              room: roomInfo.get(activeGame), mode: c.mode ?? 'ffa', resumeToken: c.sessionToken ?? '',
            });
          }
          break;
        case 'restart': {
          if (p && activeGame?.mode === 'survival' && activeGame.restartSurvivalRun()) {
            for (const target of conns) {
              if (target.game !== activeGame || target.playerId == null) continue;
              send(target.ws, {
                t: 'welcome', id: target.playerId, arena: ARENA_SIZE, hz: SERVER_TICK_HZ,
                devCheats: devCheatsEnabled && devCheatOwnerSession === target.sessionToken,
                room: roomInfo.get(activeGame), mode: 'survival', resumeToken: target.sessionToken ?? '',
              });
            }
          }
          break;
        }
        case 'input': if (p) activeGame?.setInput(p.id, m); break;
        case 'skin': if(p)activeGame?.setSkin(p.id,m.id);break;
        case 'reward': if (p) activeGame?.chooseSurvivalReward(p.id, m.id); break;
        case 'class': if (p) activeGame?.chooseClass(p.id, m.id); break;
        case 'devClass':
          if (p && devCheatsEnabled && devCheatOwnerSession === c.sessionToken) activeGame?.debugSetClass(p.id, m.id);
          break;
      }
    }
    function close() {
      conns.delete(c);
      if (c.lobby) {
        const seat = c.lobby.seats.find(member => member.owner === c);
        if (seat) { seat.owner = null; seat.ready = false; seat.expires = Date.now() + reconnectGraceMs; broadcastLobby(c.lobby); }
        c.lobby = undefined;
      }
      if (c.playerId == null || !c.game) return;
      const session = c.sessionToken ? resumeSessions.get(c.sessionToken) : undefined;
      if (session?.owner === c) {
        session.owner = null;
        session.expiresAt = Date.now() + reconnectGraceMs;
        c.game.suspendPlayer(c.playerId);
      } else if (!session) {
        c.game.removePlayer(c.playerId);
      }
    }
    return { message, close };
  }

  // Each arena advances on the same clock and owns its simulation and broadcasts.
  const dt = 1 / SERVER_TICK_HZ;
  let last = performance.now(), acc = 0;
  let nextSessionSweep = Date.now() + 250;
  const lastLeaderboardSecond=new Map<Game,number>();
  const loop = setInterval(() => {
    const wallNow = Date.now();
    if (wallNow >= nextSessionSweep) {
      nextSessionSweep = wallNow + 250;
      for (const lobby of lobbies.values()) {
        for (const seat of [...lobby.seats]) if (!seat.owner && seat.expires <= wallNow) removeSeat(lobby,seat);
        if (!lobby.readySince) continue;
        const remaining = readyCountdown(lobby);
        if (lobby.readySince && remaining === 0) startMatch(lobby);
        else if (remaining !== lobby.countdown) broadcastLobby(lobby);
      }
      for (const [token, session] of resumeSessions) {
        if (session.owner || session.expiresAt > wallNow) continue;
        session.game.removePlayer(session.playerId);
        resumeSessions.delete(token);
        if (devCheatOwnerSession === token) devCheatOwnerSession = null;
      }
      for (const [code, world] of privateRooms) {
        if (world.players.size) continue;
        privateRooms.delete(code);
        roomInfo.delete(world);
        lastLeaderboardSecond.delete(world);
        worlds.splice(worlds.indexOf(world), 1);
      }
    }
    const now = performance.now();
    acc = Math.min(acc + (now - last) / 1000, 0.25);
    last = now;
    let stepped = false;
    while (acc >= dt) {
      for(const world of worlds)if(world.players.size>0)world.step(dt);
      acc -= dt;
      stepped = true;
    }
    if (!stepped) return;

    for (const world of worlds) {
      const clients=[...conns].filter(c=>c.game===world&&c.playerId!=null&&c.ws.readyState===1);
      for (const ev of world.drainEvents()) {
        if (ev.type === 'dead') {
          const feed = {
            t: 'feed' as const,
            killerId: ev.killerId, victimId: ev.id, mode: world.mode,
            killer: ev.killer,
            victim: ev.victim,
            killerClass: ev.killerClass,
            victimClass: ev.victimClass,
            killerTeam: ev.killerTeam,
            victimTeam: ev.victimTeam,
          };
          for (const c of clients) send(c.ws, feed);
          for (const c of clients) {
            if (c.playerId === ev.id) {
              send(c.ws, {
                t: 'dead', score: ev.score, level: ev.level, killer: ev.killer,
                killerClass: ev.killerClass, victimClass: ev.victimClass,
                kills: ev.kills, damageDealt: ev.damageDealt,
                damageTaken: ev.damageTaken, lifetime: ev.lifetime,
              });
            }
          }
        }
      }

      if(!clients.length)continue;
      const leaderboard = Math.floor(world.tick/SERVER_TICK_HZ) !== lastLeaderboardSecond.get(world)
        ? (world.mode === 'teams'
          ? { t: 'lb' as const, mode: 'teams' as const, ...world.teamLeaderboard() }
          : world.mode === 'survival'
            ? { t: 'lb' as const, mode: 'survival' as const, ...world.survivalLeaderboard() }
            : { t: 'lb' as const, mode: 'ffa' as const, top: world.leaderboard() })
        : null;
      if(leaderboard)lastLeaderboardSecond.set(world,Math.floor(world.tick/SERVER_TICK_HZ));
      const ready=clients.filter(c=>{
        if(c.ws.bufferedAmount<=SNAPSHOT_BACKLOG){c.stalledSince=0;return true;}
        if(!c.stalledSince)c.stalledSince=wallNow;
        if(c.ws.bufferedAmount>MAX_BACKLOG||wallNow-c.stalledSince>MAX_STALL_MS)c.ws.terminate();
        return false;
      });
      if(!ready.length)continue;
      const batch=world.prepareSnapshotBatch();
      for(const c of ready){
        const snap=world.snapshotFor(c.playerId!,devCheatsEnabled&&devCheatOwnerSession===c.sessionToken,batch);
        if(snap)send(c.ws,snap);
        if(leaderboard)send(c.ws,leaderboard);
      }
    }
  }, 1000 / SERVER_TICK_HZ / 2);

  return { accept, stop() { clearInterval(loop); for (const c of conns) c.ws.terminate(); conns.clear(); resumeSessions.clear(); } };
}
