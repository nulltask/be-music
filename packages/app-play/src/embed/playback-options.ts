import type { PlayScene, PlaySceneSettings } from '@be-music/player-browser/host';
import {
  PLAYBACK_HI_SPEED_MAX,
  type BeMusicPlaybackOptionChange,
  type BeMusicPlaybackOptions,
} from '@be-music/player-ui';
import { DEFAULT_HISPEED } from '@be-music/player-scene-model';

/** What the viewer picked in the controls' options menu. It lasts until the page closes. */
export type EmbedPlaybackOptions = Omit<BeMusicPlaybackOptions, 'hiSpeedLocked'>;

export const DEFAULT_EMBED_PLAYBACK_OPTIONS: EmbedPlaybackOptions = {
  keySound: true,
  bgm: true,
  invisibleNotes: false,
  hiSpeed: DEFAULT_HISPEED,
};

/** The settings a play starts with under `options`. */
export function playbackOptionSettings(options: EmbedPlaybackOptions): PlaySceneSettings {
  return {
    audioVolumes: { key: options.keySound ? 1 : 0, bgm: options.bgm ? 1 : 0 },
    showInvisibleNotes: options.invisibleNotes,
    initialHiSpeed: options.hiSpeed,
    hiSpeedMax: PLAYBACK_HI_SPEED_MAX,
  };
}

/** Applies one change to the running play, and returns the options with it. */
export function applyPlaybackOption(
  options: EmbedPlaybackOptions,
  change: BeMusicPlaybackOptionChange,
  scene: Pick<PlayScene, 'setAudioVolume' | 'setShowInvisibleNotes' | 'setHiSpeed'>,
): EmbedPlaybackOptions {
  switch (change.key) {
    case 'keySound':
      scene.setAudioVolume('key', change.value ? 1 : 0);
      break;
    case 'bgm':
      scene.setAudioVolume('bgm', change.value ? 1 : 0);
      break;
    case 'invisibleNotes':
      scene.setShowInvisibleNotes(change.value);
      break;
    case 'hiSpeed':
      scene.setHiSpeed(change.value);
      break;
  }
  return { ...options, [change.key]: change.value };
}
