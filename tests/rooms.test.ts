import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Game } from '../src/server/game';
import { runWorlds } from '../src/server/rooms';
import type { ServerMessage } from '../src/shared/protocol';

test('single-world sessions enforce the hosted mode and restore the guest tank after a link drop', () => {
  const world = new Game(undefined, 0, 'teams', 2);
  const room = runWorlds([world], randomUUID);
  function connect() {
    const messages: ServerMessage[] = [];
    const peer = room.accept({
      readyState: 1, bufferedAmount: 0, terminate() {},
      send(text) { messages.push(JSON.parse(text)); }
    })!;
    return { peer, messages };
  }
  try {
    const host = connect(), guest = connect();
    host.peer.message(JSON.stringify({ t:'join', name:'Host', mode:'teams' }));
    guest.peer.message(JSON.stringify({ t:'join', name:'Guest', mode:'survival' }));
    const welcome = guest.messages[0];
    assert.ok(welcome.t === 'welcome' && welcome.mode === 'teams');
    assert.equal(world.players.size, 2);
    const extra = connect();
    extra.peer.message(JSON.stringify({ t:'join', name:'Extra' }));
    assert.equal(extra.messages[0].t, 'err');
    guest.peer.close();
    const resumed = connect();
    resumed.peer.message(JSON.stringify({ t:'join', name:'Guest', resumeToken:welcome.resumeToken }));
    const again = resumed.messages[0];
    assert.ok(again.t === 'welcome' && again.id === welcome.id && again.mode === 'teams');
  } finally { room.stop(); }
});


test('a private room broadcasts deaths only to its own connections', async () => {
  const worlds = [new Game(undefined, 0, 'teams')];
  const runtime = runWorlds(worlds, randomUUID);
  function enter(title:string) {
    const messages: ServerMessage[] = [];
    const connection = runtime.accept({readyState:1, bufferedAmount:0, terminate(){},
      send(text){ messages.push(JSON.parse(text)); }})!;
    connection.message(JSON.stringify({t:'join', name:title, mode:'teams', create:{title,limit:4}}));
    connection.message(JSON.stringify({t:'ready',value:true,revision:0}));
    return messages;
  }
  try {
    const first = enter('Alpha'), second = enter('Bravo');
    await new Promise(resolve => setTimeout(resolve,5500));
    const welcome = first.find(m => m.t === 'welcome')!;
    assert.ok(welcome.t === 'welcome' && welcome.room);
    worlds[1].events.push({type:'dead', id:welcome.id, killerId:null, killer:'Arena', killerClass:null,
      killerTeam:null, victim:'Alpha', victimClass:'basic', victimTeam:'blue', score:0, level:1, kills:0,
      damageDealt:0, damageTaken:50, lifetime:1});
    await new Promise(resolve => setTimeout(resolve,150));
    assert.ok(first.some(m => m.t === 'feed' && m.victim === 'Alpha'));
    assert.ok(second.some(m => m.t === 's'));
    assert.ok(second.every(m => m.t !== 'feed' && m.t !== 'dead'));
  } finally { runtime.stop(); }
});

test('private lobby enforces host settings, unanimous readiness and reconnect ownership', async () => {
  const worlds = [new Game(undefined,0,'ffa')];
  const runtime = runWorlds(worlds,randomUUID);
  function connect() {
    const messages:ServerMessage[] = [];
    const peer = runtime.accept({readyState:1, bufferedAmount:0, terminate(){},send(text){messages.push(JSON.parse(text));}})!;
    return {send:(m:object)=>peer.message(JSON.stringify(m)), close:peer.close, messages,
      lobby:()=>messages.filter(m=>m.t==='lobby').at(-1)!};
  }
  try {
    const host=connect(), guest=connect();
    host.send({t:'join',create:{title:'Squad',limit:3}});
    const {code,resumeToken}=host.lobby();
    assert.match(code, /^[0-9]{4}$/);
    guest.send({t:'join',code});
    guest.send({t:'settings',mode:'royale',limit:2});
    assert.equal(host.lobby().mode,'ffa');
    host.send({t:'ready',value:true,revision:0});
    host.send({t:'start',revision:0});
    assert.equal(worlds.length,1);
    host.send({t:'settings',mode:'teams',limit:2});
    assert.ok(host.lobby().players.every(p=>!p.ready));
    guest.send({t:'ready',value:true,revision:0});
    host.send({t:'ready',value:true,revision:1});
    host.send({t:'start',revision:1});
    assert.equal(worlds.length,1);
    host.close();
    assert.equal(guest.lobby().players[0].connected,false);
    const back=connect();
    back.send({t:'join',code,resumeToken});
    assert.equal(back.lobby().self,back.lobby().host);
    assert.equal(back.lobby().players.length,2);
    for (const member of [guest,back]) member.send({t:'ready',value:true,revision:1});
    guest.send({t:'start',revision:1});
    assert.equal(worlds.length,1);
    guest.send({t:'ready',value:false,revision:1});
    back.send({t:'start',revision:1});
    assert.equal(worlds.length,1);
    back.send({t:'leave'});
    assert.equal(guest.lobby().self,guest.lobby().host);
    guest.send({t:'ready',value:true,revision:1});
    assert.equal(guest.lobby().countdown,5);
    await new Promise(resolve => setTimeout(resolve,5500));
    assert.equal(worlds[1].mode,'teams');
    assert.equal(worlds[1].playerLimit,2);
    assert.equal(worlds[1].players.size,1);
  } finally {runtime.stop();}
});
