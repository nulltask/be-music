import { DEFAULT_PLAY_OPTIONS, PLAY_OPTION_CHOICES } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { canCyclePlayOption, offeredPlayOptionChoices } from './offered-options.ts';

const sortChoices = PLAY_OPTION_CHOICES.sort!.slice(0, 2);
const gauges = ['GROOVE', 'HARD', 'EASY'] as const;

describe('offeredPlayOptionChoices', () => {
  it('offers every choice without the host’s, and the sorts there are', () => {
    expect(offeredPlayOptionChoices({ sortChoices })).toEqual({ ...PLAY_OPTION_CHOICES, sort: sortChoices });
  });

  it('offers only what the host names of an option', () => {
    const offered = offeredPlayOptionChoices({ sortChoices, playOptionChoices: () => ({ gauge1P: gauges }) });
    expect(offered).toEqual({ ...PLAY_OPTION_CHOICES, gauge1P: gauges, sort: sortChoices });
  });
});

it('only an option with a fixed set of choices cycles', () => {
  expect(canCyclePlayOption(DEFAULT_PLAY_OPTIONS, 'hsFix')).toBe(true);
  expect(canCyclePlayOption(DEFAULT_PLAY_OPTIONS, 'hiSpeed')).toBe(false);
});
