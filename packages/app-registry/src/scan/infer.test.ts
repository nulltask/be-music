import { describe, expect, test } from 'vite-plus/test';
import { commonText, fillTrackInformation, inferTrackInformation } from './infer.ts';

describe('commonText', () => {
  test('keeps a text every chart has as it is', () => {
    expect(commonText(['Song', 'Song'])).toBe('Song');
    expect(commonText(['Song [ANOTHER]'])).toBe('Song [ANOTHER]');
    expect(commonText(['  Song  ', 'Song'])).toBe('Song');
  });

  test('takes the common beginning without the marks that lead into the difference', () => {
    expect(commonText(['Song [NORMAL]', 'Song [HYPER]', 'Song [ANOTHER]'])).toBe('Song');
    expect(commonText(['Song -7KEY-', 'Song -14KEY-'])).toBe('Song');
    expect(commonText(['曲名 (SPN)', '曲名 (SPH)'])).toBe('曲名');
    expect(commonText(['ATM', 'ATM / obj: someone'])).toBe('ATM');
    expect(commonText(['Song', 'Song [HYPER]'])).toBe('Song');
  });

  test('does not split a character, and gives nothing when the texts share nothing', () => {
    expect(commonText(['😀a', '😀b'])).toBe('😀');
    expect(commonText(['Alpha', 'Beta'])).toBeUndefined();
    expect(commonText(['[A]', '[B]'])).toBeUndefined();
    expect(commonText([])).toBeUndefined();
    expect(commonText(['', '  '])).toBeUndefined();
  });
});

describe('inferTrackInformation', () => {
  test('reads each field from the charts that have it', () => {
    expect(
      inferTrackInformation([
        { title: 'Song [NORMAL]', artist: 'ATM', genre: "drum'n'bass" },
        { title: 'Song [HYPER]', artist: 'ATM / obj: X', genre: "drum'n'bass" },
        { title: 'Song [ANOTHER]' },
      ]),
    ).toEqual({ title: 'Song', artist: 'ATM', genre: "drum'n'bass" });
    expect(inferTrackInformation([{ title: 'A' }, { title: 'B' }])).toEqual({});
    expect(inferTrackInformation([])).toEqual({});
  });
});

describe('fillTrackInformation', () => {
  test('fills only what the author left empty', () => {
    expect(fillTrackInformation({ title: 'Mine' }, { title: 'Song', artist: 'ATM' })).toEqual({
      title: 'Mine',
      artist: 'ATM',
    });
    expect(fillTrackInformation(undefined, { title: 'Song' })).toEqual({ title: 'Song' });
    expect(fillTrackInformation({ title: 'Mine', artist: 'Me', genre: 'G' }, { title: 'Song' })).toBeUndefined();
    expect(fillTrackInformation({}, {})).toBeUndefined();
    expect(fillTrackInformation({}, { title: 'abcdef' }, 3)).toEqual({ title: 'abc' });
  });
});
