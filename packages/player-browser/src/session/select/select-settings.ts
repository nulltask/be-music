import { nextChoice, REPLAY_AUTO_SAVE_RULES, type ReplayAutoSaveRule } from '@be-music/player-scene-model';
import type { SelectFrame, SelectIntent } from '../../view/types.ts';
import { setSceneVolume, type SceneVolumeSettings } from '../scene-volumes.ts';

/** The replay slots' auto-save rules, which the host keeps. */
export interface ReplayAutoSaveSettings {
  read(): readonly ReplayAutoSaveRule[];
  set(slot: number, rule: ReplayAutoSaveRule): void;
}

/** The settings dialogs a select skin's buttons open. */
export interface SelectSettingEvents {
  /** The player asked for the skin's options. */
  skinConfig?(): void;
  /** The player asked for the settings of the lane keys. */
  keyConfig?(): void;
}

/** The player's settings beside the play options that a select skin shows, and that its buttons and sliders change. */
export interface SelectSettings {
  readonly volumes?: SceneVolumeSettings;
  readonly replayAutoSave?: ReplayAutoSaveSettings;
  /** Whether a play started now may better the record's score. */
  readonly savesScore?: () => boolean;
  readonly on: SelectSettingEvents;
}

/** The settings as the frame carries them. */
export function readSelectSettings({
  volumes,
  replayAutoSave,
  savesScore,
}: SelectSettings): Pick<SelectFrame, 'volumes' | 'replayAutoSave' | 'savesScore'> {
  return {
    ...(volumes !== undefined ? { volumes: volumes.read() } : {}),
    ...(replayAutoSave !== undefined ? { replayAutoSave: replayAutoSave.read() } : {}),
    ...(savesScore !== undefined ? { savesScore: savesScore() } : {}),
  };
}

/** The intents {@link runSettingIntent} answers. */
export type SelectSettingIntent = Extract<
  SelectIntent,
  { type: 'skin-config' | 'key-config' | 'replay-auto-save' | 'set-volume' }
>;

/** Changes or opens the setting a view asked for. Returns whether the option-change cue plays. */
export function runSettingIntent(intent: SelectSettingIntent, settings: SelectSettings): boolean {
  switch (intent.type) {
    case 'skin-config':
      settings.on.skinConfig?.();
      return false;
    case 'key-config':
      settings.on.keyConfig?.();
      return false;
    case 'set-volume':
      setSceneVolume(settings.volumes, intent);
      return false;
    case 'replay-auto-save': {
      const rule = settings.replayAutoSave?.read()[intent.slot];
      if (rule === undefined) return false;
      settings.replayAutoSave!.set(intent.slot, nextChoice(REPLAY_AUTO_SAVE_RULES, rule, intent.step));
      return true;
    }
  }
}
