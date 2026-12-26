import {
  clampHiSpeed,
  cyclePlayOptionValue,
  HISPEED_STEP,
  resolvePlayOptionValue,
  stepClassicHiSpeed,
  type PlayOptions,
} from '@be-music/player-scene-model';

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
