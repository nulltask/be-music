// The player's settings a skin shows and changes by its own controls: the volumes, and the replay slots' auto-save
// rules. The Options dialog holds the same settings, so a change made on a screen shows there and is remembered.
import { setMasterVolume } from '@be-music/player-browser/audio';
import type {
  PlayScene,
  ReplayAutoSaveSettings,
  SceneVolumeChannel,
  SceneVolumeSettings,
} from '@be-music/player-browser/host';
import { resolvePlannedRecordPolicy, resolveReplayRecordPolicy } from '@be-music/player-engine/records';
import type { BeMusicReplay } from '@be-music/player-engine/replay';
import type { PlayerGUIState } from '../types.ts';
import { plannedPlayOf, type RecordConsequenceState } from './record-consequence.ts';
import { storeVolumes } from './settings.ts';

/** The volume options, in percent. */
export type VolumeOption = 'masterVolume' | 'keyVolume' | 'bgmVolume';

const VOLUME_OPTIONS: Readonly<Record<SceneVolumeChannel, VolumeOption>> = {
  master: 'masterVolume',
  key: 'keyVolume',
  bgm: 'bgmVolume',
};

const REPLAY_AUTO_SAVE_OPTIONS = [
  'replaySlotAutoSave1',
  'replaySlotAutoSave2',
  'replaySlotAutoSave3',
  'replaySlotAutoSave4',
] as const;

/** An option a skin's own controls change. */
export type SceneSettingOption = VolumeOption | (typeof REPLAY_AUTO_SAVE_OPTIONS)[number];

type VolumeState = Pick<PlayerGUIState, VolumeOption | 'muted'>;

/** Applies the volume `option` as the settings have it to what sounds now, and remembers the volumes. */
export function applyVolumeOption(
  option: VolumeOption,
  settings: VolumeState,
  play: Pick<PlayScene, 'setAudioVolume'> | undefined,
): void {
  if (option === 'masterVolume') setMasterVolume(settings.muted ? 0 : settings.masterVolume / 100);
  else play?.setAudioVolume(option === 'keyVolume' ? 'key' : 'bgm', settings[option] / 100);
  storeVolumes({
    masterVolume: settings.masterVolume,
    muted: settings.muted,
    keyVolume: settings.keyVolume,
    bgmVolume: settings.bgmVolume,
  });
}

/** The settings the scenes take. */
export interface SceneSettings {
  readonly volumes: SceneVolumeSettings;
  readonly replayAutoSave: ReplayAutoSaveSettings;
  /**
   * Whether a play may better its record's score: as the options are now, with PRACTICE as the play has it, or as
   * `replay` was played.
   */
  savesScore(play?: { readonly practice?: boolean; readonly replay?: BeMusicReplay }): boolean;
}

export interface SceneSettingsDeps {
  readonly settings: VolumeState &
    Pick<PlayerGUIState, (typeof REPLAY_AUTO_SAVE_OPTIONS)[number]> &
    RecordConsequenceState;
  /** The play, whose key and BGM volumes change while it runs. */
  readonly gameplayView: () => Pick<PlayScene, 'setAudioVolume'> | undefined;
  /** Shows an option's new value in the Options dialog. */
  readonly refreshOption: (option: SceneSettingOption) => void;
  readonly scheduleSettingsSave: () => void;
}

/**
 * The scenes' view of the player's settings. A volume set on a screen is kept in whole percent, and leaves Mute alone.
 */
export function createSceneSettings({
  settings,
  gameplayView,
  refreshOption,
  scheduleSettingsSave,
}: SceneSettingsDeps): SceneSettings {
  return {
    volumes: {
      read: () => ({
        master: settings.masterVolume / 100,
        key: settings.keyVolume / 100,
        bgm: settings.bgmVolume / 100,
      }),
      set: (channel, value) => {
        const option = VOLUME_OPTIONS[channel];
        const percent = Math.round(value * 100);
        if (settings[option] === percent) return;
        settings[option] = percent;
        applyVolumeOption(option, settings, gameplayView());
        refreshOption(option);
        scheduleSettingsSave();
      },
    },
    replayAutoSave: {
      read: () => REPLAY_AUTO_SAVE_OPTIONS.map((option) => settings[option]),
      set: (slot, rule) => {
        const option = REPLAY_AUTO_SAVE_OPTIONS[slot];
        if (option === undefined) return;
        settings[option] = rule;
        refreshOption(option);
        scheduleSettingsSave();
      },
    },
    savesScore: ({ practice, replay } = {}) =>
      replay !== undefined
        ? resolveReplayRecordPolicy(replay).updatesScore
        : resolvePlannedRecordPolicy(plannedPlayOf(practice === undefined ? settings : { ...settings, practice }))
            .policy.updatesScore,
  };
}
