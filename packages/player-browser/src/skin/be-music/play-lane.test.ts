import { describe, expect, test } from 'vite-plus/test';
import { resolvePlayLaneKind, resolvePlayLaneSide } from './play-lane.ts';

describe('resolvePlayLaneKind', () => {
  test('reads the kind off the play variant', () => {
    expect(resolvePlayLaneKind({ chartPlayVariant: '7' }, '16')).toBe('scratch');
    expect(resolvePlayLaneKind({ chartPlayVariant: '7' }, '12')).toBe('black');
    expect(resolvePlayLaneKind({ chartPlayVariant: '14' }, '26')).toBe('scratch');
    expect(resolvePlayLaneKind({ chartPlayVariant: 'generic-4' }, '11')).toBe('white');
  });

  test.each([
    ['26', '14'],
    ['17', '7'],
  ] as const)('reads a foot pedal on %s as the pedal', (footPedalChannel, chartPlayVariant) => {
    const play = { chartPlayVariant, footPedalChannel };
    expect(resolvePlayLaneKind(play, footPedalChannel)).toBe('pedal');
    expect(resolvePlayLaneKind(play, '16')).toBe('scratch');
    expect(resolvePlayLaneKind(play, '11')).toBe('white');
  });
});

describe('resolvePlayLaneSide', () => {
  test('gives a double-play chart both sides and every other chart one', () => {
    expect(resolvePlayLaneSide({ chartPlayVariant: '14' }, '21')).toBe('2P');
    expect(resolvePlayLaneSide({ chartPlayVariant: '14' }, '11')).toBe('1P');
    expect(resolvePlayLaneSide({ chartPlayVariant: '9' }, '22')).toBe('1P');
    expect(resolvePlayLaneSide({ chartPlayVariant: 'generic-70' }, '21')).toBe('1P');
    expect(resolvePlayLaneSide({ chartPlayVariant: '14' }, undefined)).toBe('1P');
  });

  test('keeps a foot pedal on the player’s one side', () => {
    expect(resolvePlayLaneSide({ chartPlayVariant: '14', footPedalChannel: '26' }, '26')).toBe('1P');
  });
});
