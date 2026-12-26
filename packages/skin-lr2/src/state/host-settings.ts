import type { ReplayAutoSaveRule } from '@be-music/player-scene-model';
import { LR2_BUTTON, LR2_NUM, LR2_SLIDER } from '../ids/index.ts';

/** The player's volumes as LR2 keeps them, 0..1 each here: the whole mix, the key sounds and the BGM. */
export interface LR2Volumes {
  readonly master: number;
  readonly key: number;
  readonly bgm: number;
}

const VOLUME_CHANNELS: Readonly<Record<number, keyof LR2Volumes>> = {
  [LR2_SLIDER.MASTER_VOLUME]: 'master',
  [LR2_SLIDER.KEY_VOLUME]: 'key',
  [LR2_SLIDER.BGM_VOLUME]: 'bgm',
};

/** The volume a slider (17-19) shows and sets; `undefined` for another type. */
export function lr2VolumeSliderChannel(type: number): keyof LR2Volumes | undefined {
  return VOLUME_CHANNELS[type];
}

/** Where a volume slider (17-19) stands, 0..1; `undefined` for another type or without volumes. */
export function resolveLR2VolumeSlider(type: number, volumes: LR2Volumes | undefined): number | undefined {
  const channel = lr2VolumeSliderChannel(type);
  return channel === undefined || volumes === undefined ? undefined : clampVolume(volumes[channel]);
}

/** The volume numbers (57 master, 58 keys, 59 BGM), 0 to 100; `undefined` for another number or without volumes. */
export function resolveLR2VolumeNumber(num: number, volumes: LR2Volumes | undefined): number | undefined {
  if (volumes === undefined || num < LR2_NUM.MASTER_VOLUME || num > LR2_NUM.BGM_VOLUME) return undefined;
  const channel = (['master', 'key', 'bgm'] as const)[num - LR2_NUM.MASTER_VOLUME];
  return channel === undefined ? undefined : Math.round(clampVolume(volumes[channel]) * 100);
}

function clampVolume(volume: number): number {
  return Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 1;
}

/**
 * The choices of LR2's replay save button (83, `config.play.replay` 0-4): never, always, on an EX score that beats or
 * equals the best, on a clear, and on a full combo.
 */
export const LR2_REPLAY_SAVE_CYCLE: readonly ReplayAutoSaveRule[] = [
  'never',
  'always',
  'score-update-or-equal',
  'lr2:clear',
  'lr2:full-combo',
];

/** The labels of {@link LR2_REPLAY_SAVE_CYCLE} (text 81), as LR2's `optionstr.csv` names them. */
const REPLAY_SAVE_LABELS = ['OFF', 'ALWAYS', 'HISCORE', 'CLEAR', 'FULLCOMBO'] as const;

/**
 * The cell of the replay save button for a rule. One LR2 does not have draws the cell nearest to it: CLEAR for a better
 * clear lamp, HISCORE for any other record it follows.
 */
export function lr2ReplaySaveCell(rule: ReplayAutoSaveRule): number {
  const cell = LR2_REPLAY_SAVE_CYCLE.indexOf(rule);
  if (cell >= 0) return cell;
  return LR2_REPLAY_SAVE_CYCLE.indexOf(rule.startsWith('clear-') ? 'lr2:clear' : 'score-update-or-equal');
}

/** The replay save label (text 81) for a rule, by its cell ({@link lr2ReplaySaveCell}). */
export function lr2ReplaySaveText(rule: ReplayAutoSaveRule): string {
  return REPLAY_SAVE_LABELS[lr2ReplaySaveCell(rule)]!;
}

/** The rule a click on the replay save button moves to, one `step` from the cell `rule` draws, going round. */
export function stepLR2ReplaySave(rule: ReplayAutoSaveRule, step: 1 | -1): ReplayAutoSaveRule {
  const count = LR2_REPLAY_SAVE_CYCLE.length;
  return LR2_REPLAY_SAVE_CYCLE[(lr2ReplaySaveCell(rule) + step + count) % count]!;
}

/**
 * The cell of a button that shows a setting kept outside the play options: the volumes' switch (31), always on, and the
 * replay save (83). `undefined` for another button and for a setting the host does not keep.
 */
export function resolveLR2HostButton(
  type: number,
  host: { readonly volumes?: LR2Volumes; readonly replaySave?: ReplayAutoSaveRule },
): number | undefined {
  if (type === LR2_BUTTON.VOLUME_ON) return host.volumes !== undefined ? 1 : undefined;
  if (type === LR2_BUTTON.REPLAY_SAVE) {
    return host.replaySave !== undefined ? lr2ReplaySaveCell(host.replaySave) : undefined;
  }
  return undefined;
}
