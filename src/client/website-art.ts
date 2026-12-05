import { CLASSES, PLAYER_BASE_RADIUS } from '../shared/config';
import type { TeamId, ZombieKind } from '../shared/protocol';
import { drawTank, drawZombie } from './render';

type Surface = CanvasRenderingContext2D;
const index = new Map(CLASSES.map((tank, i) => [tank.id, i]));

export function tank(ctx: Surface, id: string, x: number, y: number, radius: number,
  angle: number, team: TeamId | null = null, mine = true, shotAge = 1, barrel = 0) {
  const shots: number[] = [];
  shots[barrel] = 0;
  drawTank(ctx, {id: 0, name: '', x, y, a: angle, r: radius, hp: 1, mhp: 1,
    cls: index.get(id) ?? 0, lv: 1, prot: 0, vis: 1, team, shots}, mine, shotAge * 30);
}

export function definition(id: string) { return CLASSES[index.get(id) ?? 0]; }

function zombie(ctx: Surface, kind: ZombieKind, x: number, y: number, r: number) {
  drawZombie(ctx, {id: 0, kind, x, y, r, angle: Math.PI, hp: 1, mhp: 1, visibility: 1,
    hitAngle: 0, hitFlash: 0, protected: false, bossKind: null, bossPhase: 'idle',
    bossTimer: 0, specialPhase: 'idle', specialTimer: 0});
}

function round(ctx: Surface, x: number, y: number, color: string) {
  ctx.beginPath();
  ctx.arc(x, y, 4, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

// Draw a shot from its active barrel and use the same clock for muzzle recoil.
function firingTank(ctx: Surface, id: string, x: number, y: number, r: number, angle: number,
  time: number, range: number, team: TeamId | null = null, mine = true) {
  const barrels = definition(id).barrels;
  const cadence = .9;
  const volley = Math.floor(time / cadence);
  const age = time - volley * cadence;
  const active = volley % barrels.length;
  tank(ctx, id, x, y, r, angle, team, mine, age, active);
  if (age >= .48) return;
  const barrel = barrels[active], direction = angle + barrel.angle;
  const scale = r / PLAYER_BASE_RADIUS;
  const distance = barrel.length * scale + range * age / .48;
  const offset = barrel.offset * scale;
  const cos = Math.cos(direction), sin = Math.sin(direction);
  ctx.save();
  ctx.globalAlpha = Math.min(1, (.48 - age) / .12);
  round(ctx, x + distance * cos - offset * sin, y + distance * sin + offset * cos,
    team === 'red' || !mine ? '#f0525c' : '#00b2e1');
  ctx.restore();
}

export function study(ctx: Surface, id: string, time: number, evolving: boolean) {
  ctx.clearRect(0, 0, 640, 420);
  ctx.strokeStyle = '#b7e9ef25'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(320, 210, 156, 0, Math.PI * 2); ctx.stroke();
  if (evolving && time < .5) {
    ctx.save(); ctx.globalAlpha = 1 - time / .5; ctx.strokeStyle = '#b9ff72';
    ctx.beginPath(); ctx.arc(292, 218, 80 + time * 150, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  firingTank(ctx, id, 292, 218, 75, -.25 + .16 * Math.sin(time), time + .18, 110);
}

// Each vignette occupies the same 320 × 150 arena window.
export function mode(ctx: Surface, id: string, time = 0) {
  ctx.clearRect(0, 0, 320, 150);
  const drift = Math.sin(time * 1.3);
  if (id === 'teams') {
    ctx.fillStyle = '#00b7f019'; ctx.fillRect(0, 0, 76, 150);
    ctx.fillStyle = '#f0525c20'; ctx.fillRect(244, 0, 76, 150);
    firingTank(ctx, 'twin', 75, 58 + drift * 4, 18, .12, time + .18, 120, 'blue');
    tank(ctx, 'basic', 108 + drift * 7, 108, 14, -.32, 'blue');
    firingTank(ctx, 'machine', 243, 75, 22, Math.PI, time + .33, 115, 'red');
  } else if (id === 'royale') {
    const radius = 59 + 8 * Math.cos(time * .8);
    ctx.beginPath(); ctx.rect(0, 0, 320, 150); ctx.arc(157, 73, radius, 0, Math.PI*2, true);
    ctx.fillStyle = '#e9535926'; ctx.fill('evenodd');
    ctx.beginPath(); ctx.arc(157, 73, radius, 0, Math.PI*2);
    ctx.strokeStyle = '#da545b'; ctx.lineWidth = 2; ctx.stroke();
    firingTank(ctx, 'sniper', 134 - drift * 4, 87, 16, -.56, time + .2, 28);
    tank(ctx, 'flank', 188, 54 + drift * 4, 13, 2.67, null, false);
  } else if (id === 'survival') {
    firingTank(ctx, 'triple', 89, 84, 23, -.15, time + .26, 90);
    tank(ctx, 'basic', 66, 42, 13, .22);
    zombie(ctx, 'shambler', 220 - drift * 8, 55, 19);
    zombie(ctx, 'runner', 195 - 12 * Math.sin(time * 2), 101 + drift * 4, 14);
    zombie(ctx, 'shambler', 259 - drift * 5, 94, 13);
  } else {
    firingTank(ctx, 'triplet', 97, 91 + drift * 6, PLAYER_BASE_RADIUS, -.28, time + .14, 75);
    firingTank(ctx, 'twin', 226, 54 - drift * 4, 21, 2.85, time + .36, 82, null, false);
  }
}
