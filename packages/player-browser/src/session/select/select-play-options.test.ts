import { DEFAULT_PLAY_OPTIONS, type PlayOptions } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { steppedPlayOption } from './select-play-options.ts';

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
