import { describe, expect, it } from 'vite-plus/test';
import {
  hasChartSystemSounds,
  layerChartSystemSound,
  replacesThemeSystemSound,
  resolveChartResultSound,
  resolveChartSystemSoundPaths,
} from './chart-sounds.ts';

describe('resolveChartSystemSoundPaths', () => {
  it('reads the sound headers and the mode', () => {
    expect(
      resolveChartSystemSoundPaths({
        decideFile: 'd.wav',
        playStopFile: ' s.wav ',
        resultFile: 'r.wav',
        resultClearFile: 'c.wav',
        resultFailFile: 'f.wav',
        resultFirstFile: '1.wav',
        songSoundMode: 'mix',
      }),
    ).toEqual({
      decide: 'd.wav',
      playStop: 's.wav',
      result: 'r.wav',
      clear: 'c.wav',
      fail: 'f.wav',
      first: '1.wav',
      mix: true,
    });
  });

  it('plays in place of the theme by default, and an empty path names none', () => {
    const sounds = resolveChartSystemSoundPaths({ decideFile: '  ', songSoundMode: 'EXCLUSIVE' });
    expect(sounds).toEqual({ mix: false });
    expect(hasChartSystemSounds(sounds)).toBe(false);
    expect(hasChartSystemSounds(resolveChartSystemSoundPaths({ resultFile: 'r.wav' }))).toBe(true);
    expect(resolveChartSystemSoundPaths(undefined)).toEqual({ mix: false });
  });
});

describe('resolveChartResultSound', () => {
  const all = { result: 'r', clear: 'c', fail: 'f', first: '1', mix: false };

  it('takes the first-play sound, then the verdict, then the generic sound', () => {
    expect(resolveChartResultSound(all, true, true)).toBe('1');
    expect(resolveChartResultSound(all, true, false)).toBe('c');
    expect(resolveChartResultSound(all, false, false)).toBe('f');
    expect(resolveChartResultSound({ result: 'r', first: '1', mix: false }, false, false)).toBe('r');
    expect(resolveChartResultSound({ clear: 'c', mix: false }, false, true)).toBeUndefined();
  });
});

describe('replacesThemeSystemSound', () => {
  it('is true for a sound the chart names, unless it mixes', () => {
    expect(replacesThemeSystemSound({ decide: 'd', mix: false }, 'decide')).toBe(true);
    expect(replacesThemeSystemSound({ decide: 'd', mix: true }, 'decide')).toBe(false);
    expect(replacesThemeSystemSound({ result: 'r', mix: false }, 'decide')).toBe(false);
  });
});

describe('layerChartSystemSound', () => {
  it("plays the chart's sound in place of the theme's, with it under MIX", () => {
    expect(layerChartSystemSound('theme', 'chart', false)).toEqual(['chart']);
    expect(layerChartSystemSound('theme', 'chart', true)).toEqual(['theme', 'chart']);
    expect(layerChartSystemSound(undefined, 'chart', true)).toEqual(['chart']);
    expect(layerChartSystemSound('theme', undefined, false)).toEqual(['theme']);
    expect(layerChartSystemSound(undefined, undefined, true)).toEqual([]);
  });
});
