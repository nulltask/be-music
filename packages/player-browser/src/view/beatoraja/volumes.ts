/** The player's volumes as a beatoraja skin reads and sets them: its system volume is the whole mix's here. */

import type { BeatorajaVolumes } from '@be-music/skin-beatoraja/scene';
import type { PlayFrame, SceneVolumeChannel, SetVolumeIntent } from '../types.ts';

/** The volume sliders' types (`FloatPropertyFactory.RateType`): 17 system, 18 key sounds, 19 BGM. */
const VOLUME_RATES: ReadonlyMap<number, SceneVolumeChannel> = new Map([
  [17, 'master'],
  [18, 'key'],
  [19, 'bgm'],
]);

/** What a skin reads of a frame's volumes; a frame that says nothing of the mix's plays it in full. */
export function beatorajaVolumesOf(volumes: PlayFrame['volumes']): BeatorajaVolumes | undefined {
  return volumes === undefined ? undefined : { system: volumes.master ?? 1, key: volumes.key, background: volumes.bgm };
}

/** What setting rate `id` to `value` asks for, when it is a volume. */
export function beatorajaVolumeIntent(id: number, value: number): SetVolumeIntent | undefined {
  const channel = VOLUME_RATES.get(id);
  return channel === undefined ? undefined : { type: 'set-volume', channel, value };
}
