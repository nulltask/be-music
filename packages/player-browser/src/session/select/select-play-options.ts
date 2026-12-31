import {
  clampHiSpeed,
  cyclePlayOptionValue,
  HISPEED_STEP,
  KEYS_FILTER_CYCLE,
  nextChoice,
  resolvePlayOptionValue,
  SORT_CYCLE,
  stepClassicHiSpeed,
  type BrowseListOptions,
  type PlayOptions,
} from '@be-music/player-scene-model';
import type { SelectPolicy } from './select-policy.ts';

/** The list options the play options hold. */
export function listOptionsOf(options: PlayOptions): BrowseListOptions {
  return { sort: options.sort, keysFilter: options.keysFilter, difficultyFilter: options.difficultyFilter };
}

/** `options` with the filters of `list`, or `options` itself when it has them. */
export function withListFilters(
  options: PlayOptions,
  { keysFilter, difficultyFilter }: Pick<BrowseListOptions, 'keysFilter' | 'difficultyFilter'>,
): PlayOptions {
  if (options.keysFilter === keysFilter && options.difficultyFilter === difficultyFilter) return options;
  return { ...options, keysFilter, difficultyFilter };
}

/** The sort or the key mode filter of a browse position one step on, in the policy's order (LR2's by default). */
export function steppedListOption(
  { listCycles }: Pick<SelectPolicy, 'listCycles'>,
  list: Pick<BrowseListOptions, 'sort' | 'keysFilter'>,
  option: 'sort' | 'keysFilter',
): Partial<BrowseListOptions> {
  return option === 'sort'
    ? { sort: nextChoice(listCycles?.sort ?? SORT_CYCLE, list.sort) }
    : { keysFilter: nextChoice(listCycles?.keysFilter ?? KEYS_FILTER_CYCLE, list.keysFilter) };
}

/**
 * A play option's value one step on: beatoraja's panel 3 steps the visible time and the judge timing by 1 ms, the
 * hi-speed goes by its step, and any other option through its choices.
 */
export function steppedPlayOption<K extends keyof PlayOptions>(
  options: PlayOptions,
  key: K,
  step: number,
): PlayOptions[K] | undefined {
  if (key === 'noteDurationMs' || key === 'judgeTimingMs')
    return resolvePlayOptionValue(key, options[key as 'noteDurationMs' | 'judgeTimingMs'] + step) as
      | PlayOptions[K]
      | undefined;
  if (key === 'hiSpeed') {
    const { classicHiSpeed, hiSpeed } = options;
    return (
      classicHiSpeed ? stepClassicHiSpeed(hiSpeed, step) : clampHiSpeed(hiSpeed + (step < 0 ? -1 : 1) * HISPEED_STEP)
    ) as PlayOptions[K];
  }
  return cyclePlayOptionValue(key, options[key], step);
}
