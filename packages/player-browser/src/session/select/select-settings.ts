import type { RulesetId } from '@be-music/player-engine/ruleset';
import type { PlayOptionChoices, ReplayAutoSaveRule } from '@be-music/player-scene-model';
import type { BeMusicJudgeRuleset } from '@be-music/player-skin-sdk';
import type { SelectFrame, SelectIntent } from '../../view/types.ts';
import { setSceneVolume, type SceneVolumeSettings } from '../scene-volumes.ts';

/** The replay slots' auto-save rules, which the host keeps. */
export interface ReplayAutoSaveSettings {
  read(): readonly ReplayAutoSaveRule[];
  set(slot: number, rule: ReplayAutoSaveRule): void;
}

/** The judge ruleset the host plays under, which a built-in skin shows and changes. */
export interface JudgeRulesetSetting {
  read(): BeMusicJudgeRuleset;
  set(ruleset: RulesetId): void;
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
  readonly judgeRuleset?: JudgeRulesetSetting;
  /**
   * The choices of the play options a built-in skin offers only some of. The keys, and the classic skins' buttons, step
   * through the choices of their own reference all the same.
   */
  readonly playOptionChoices?: () => Partial<PlayOptionChoices>;
  /** Whether a play started now may better the record's score. */
  readonly savesScore?: () => boolean;
  readonly on: SelectSettingEvents;
}

/** The settings as the frame carries them. */
export function readSelectSettings({
  volumes,
  replayAutoSave,
  savesScore,
  judgeRuleset,
  playOptionChoices,
}: SelectSettings): Pick<
  SelectFrame,
  'volumes' | 'replayAutoSave' | 'savesScore' | 'judgeRuleset' | 'playOptionChoices'
> {
  return {
    ...(volumes !== undefined ? { volumes: volumes.read() } : {}),
    ...(replayAutoSave !== undefined ? { replayAutoSave: replayAutoSave.read() } : {}),
    ...(savesScore !== undefined ? { savesScore: savesScore() } : {}),
    ...(judgeRuleset !== undefined ? { judgeRuleset: () => judgeRuleset.read() } : {}),
    ...(playOptionChoices !== undefined ? { playOptionChoices } : {}),
  };
}

/** The intents {@link runSettingIntent} answers. */
export type SelectSettingIntent = Extract<
  SelectIntent,
  { type: 'skin-config' | 'key-config' | 'replay-auto-save' | 'set-volume' | 'set-judge-ruleset' }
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
      if (settings.replayAutoSave?.read()[intent.slot] === undefined) return false;
      settings.replayAutoSave.set(intent.slot, intent.rule);
      return true;
    }
    case 'set-judge-ruleset': {
      const current = settings.judgeRuleset?.read();
      if (current === undefined || current.selected === intent.ruleset || !current.choices.includes(intent.ruleset))
        return false;
      settings.judgeRuleset?.set(intent.ruleset);
      return true;
    }
  }
}
