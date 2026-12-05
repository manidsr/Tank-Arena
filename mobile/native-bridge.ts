import type { NativeDevice } from '../src/client/mobile';

declare const TankHaptics: { pulse(ms:number): void };
const device: NativeDevice = {
  async vibrate(cue) { TankHaptics.pulse({shot:12, hurt:28, pickup:38, death:80}[cue]); }
};
Object.assign(globalThis, {TankNative:device});
