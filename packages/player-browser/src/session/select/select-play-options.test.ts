import { DEFAULT_PLAY_OPTIONS, nextChoice, SORT_CYCLE, type PlayOptions } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { listOptionsOf, steppedListOption, steppedPlayOption, withListFilters } from './select-play-options.ts';

const options = (changes: Partial<PlayOptions>): PlayOptions => ({ ...DEFAULT_PLAY_OPTIONS, ...changes });

describe('steppedPlayOption', () => {
  it('steps the visible time and the judge timing by 1 ms', () => {
    expect(steppedPlayOption(options({ noteDurationMs: 500 }), 'noteDurationMs', 1)).toBe(501);
    expect(steppedPlayOption(options({ judgeTimingMs: 0 }), 'judgeTimingMs', -1)).toBe(-1);
  });

  it('steps the hi-speed by its step, whatever the size of the step asked for', () => {
    const up = steppedPlayOption(options({ hiSpeed: 2, classicHiSpeed: false }), 'hiSpeed', 1)!;
    expect(up).toBeGreaterThan(2);
    expect(steppedPlayOption(options({ hiSpeed: 2, classicHiSpeed: false }), 'hiSpeed', 5)).toBe(up);
    expect(steppedPlayOption(options({ hiSpeed: up, classicHiSpeed: false }), 'hiSpeed', -1)).toBeCloseTo(2);
  });

  it('takes any other option through its choices, round both ends', () => {
    const next = steppedPlayOption(options({ random1P: 'OFF' }), 'random1P', 1)!;
    expect(next).not.toBe('OFF');
    expect(steppedPlayOption(options({ random1P: next }), 'random1P', -1)).toBe('OFF');
    expect(steppedPlayOption(options({ dpFlip: true }), 'dpFlip', 1)).toBe(false);
  });
});

describe('steppedListOption', () => {
  const list = { sort: SORT_CYCLE[0]!, keysFilter: 'ALL' } as const;

  it('steps the option asked for in LR2’s order, or in the policy’s own', () => {
    expect(steppedListOption({}, list, 'sort')).toEqual({ sort: nextChoice(SORT_CYCLE, list.sort) });
    const listCycles = { sort: [SORT_CYCLE[2]!, SORT_CYCLE[0]!], keysFilter: ['ALL', 'KEYS_9'] } as const;
    expect(steppedListOption({ listCycles }, list, 'sort')).toEqual({ sort: SORT_CYCLE[2] });
    expect(steppedListOption({ listCycles }, list, 'keysFilter')).toEqual({ keysFilter: 'KEYS_9' });
  });
});

describe('withListFilters', () => {
  it('takes the filters of a list and nothing else, and gives the same options back when they have them', () => {
    const before = options({ keysFilter: 'KEYS_14', sort: 'TITLE' });
    const list = { sort: 'LEVEL', keysFilter: 'ALL', difficultyFilter: 'HYPER' } as const;
    const after = withListFilters(before, list);
    expect(listOptionsOf(after)).toEqual({ ...list, sort: 'TITLE' });
    expect(withListFilters(after, list)).toBe(after);
  });
});
