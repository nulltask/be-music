import {
  cyclePlayOptionValue,
  nextChoice,
  PLAY_OPTION_CHOICES,
  type PlayOptionChoices,
  type PlayOptions,
} from '@be-music/player-scene-model';
import type { SelectFrame } from '../types.ts';

type OfferedFrame = Pick<SelectFrame, 'playOptionChoices' | 'sortChoices'>;

/** The choices a built-in skin offers: every one, or those the host names for an option, and the sorts there are here. */
export function offeredPlayOptionChoices(frame: OfferedFrame): PlayOptionChoices {
  return { ...PLAY_OPTION_CHOICES, ...frame.playOptionChoices?.(), sort: frame.sortChoices };
}

/**
 * The value a skin's `cyclePlayOption(key, step)` moves to among the choices the host names for the option, or
 * `undefined` for an option it names none for, which steps as the session does (`steppedPlayOption`).
 */
export function cycledOfferedChoice<K extends keyof PlayOptions>(
  frame: Pick<SelectFrame, 'playOptionChoices' | 'playOptions'>,
  key: K,
  step: number,
): PlayOptions[K] | undefined {
  const choices: readonly PlayOptions[K][] | undefined = frame.playOptionChoices?.()[key];
  return choices === undefined || choices.length === 0 ? undefined : nextChoice(choices, frame.playOptions[key], step);
}

/** Whether a skin can cycle `key`: the options without a fixed set of choices (the hi-speed, the shutter) do not. */
export function canCyclePlayOption(options: PlayOptions, key: keyof PlayOptions): boolean {
  return cyclePlayOptionValue(key, options[key]) !== undefined;
}
