import { ARENA_SIZE, SURVIVAL_ARENA_SIZE, SERVER_TICK_HZ } from '../shared/config';
import type { Snapshot } from '../shared/protocol';
import { drawFrame, type View } from './render';

type SpectatorSnapshot = Pick<Snapshot, 'tick' | 'mode' | 'p' | 'b' | 'sh' | 'z' | 'd' | 'h' |
  'xpDrops' | 'pools' | 'crates' | 'explosiveIds' | 'beams' | 'effects' | 'survival' | 'royale'>;

const canvas = document.querySelector<HTMLCanvasElement>('#map')!;
const context = canvas.getContext('2d')!;
const mode = document.querySelector<HTMLSelectElement>('#mode')!;
const status = document.querySelector<HTMLElement>('#status')!;
const fullscreen = document.querySelector<HTMLButtonElement>('#fullscreen')!;
let snapshot: SpectatorSnapshot | null = null;

const requestedMode = new URLSearchParams(location.search).get('mode');
if (requestedMode && Array.from(mode.options).some(option => option.value === requestedMode)) mode.value = requestedMode;
mode.addEventListener('change', () => {
  history.replaceState(null, '', '/specte?mode=' + mode.value);
  snapshot = null;
});
fullscreen.addEventListener('click', () => {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen();
});

async function refresh() {
  try {
    const selected = mode.value;
    const response = await fetch('/api/specte?mode=' + encodeURIComponent(selected), { cache: 'no-store' });
    if (!response.ok) throw new Error('Server unavailable');
    const next = await response.json() as SpectatorSnapshot;
    if (selected === mode.value) {
      snapshot = next;
      status.textContent = next.p.length + ' playing';
    }
  } catch {
    status.textContent = 'Reconnecting';
  }
}
setInterval(() => void refresh(), 100);
void refresh();

function frame() {
  const ratio = window.devicePixelRatio || 1;
  const width = Math.round(innerWidth * ratio);
  const height = Math.round(innerHeight * ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  if (snapshot) {
    const arena = snapshot.mode === 'survival' ? SURVIVAL_ARENA_SIZE : ARENA_SIZE;
    const view: View = {
      mode: snapshot.mode, players: snapshot.p, bullets: snapshot.b, shapes: snapshot.sh,
      zombies: snapshot.z, downed: snapshot.d, healthDrops: snapshot.h,
      xpDrops: snapshot.xpDrops, pools: snapshot.pools, crates: snapshot.crates,
      explosiveIds: snapshot.explosiveIds, survival: snapshot.survival, royale: snapshot.royale,
      beams: snapshot.beams?.map(beam => ({ ...beam, age: (snapshot!.tick - beam.tick) / SERVER_TICK_HZ })),
      effects: snapshot.effects?.map(effect => ({ ...effect, age: (snapshot!.tick - effect.tick) / SERVER_TICK_HZ })),
      renderTick: snapshot.tick,
    };
    drawFrame(context, width, height, { x: arena / 2, y: arena / 2 }, view, -1, 1, true);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
