import type { BeMusicReplay } from '@be-music/player-engine/replay';

export const DEVICE_CLASSES = ['keyboard', 'controller', 'touch', 'mixed', 'unknown'] as const;
export type DeviceClass = (typeof DEVICE_CLASSES)[number];

/** A replay can declare controls that the player never touched. Count only sources that produced events. */
export function replayDevice(replay: Pick<BeMusicReplay, 'play' | 'inputs'>): DeviceClass {
  const used = new Set(replay.inputs.map((input) => input.source));
  const devices = new Set(
    replay.play.inputSources.filter((source) => used.has(source.id)).map((source) => source.device),
  );
  return devices.size > 1 ? 'mixed' : (devices.values().next().value ?? 'unknown');
}
