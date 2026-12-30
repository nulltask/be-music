import { describe, expect, test } from 'vite-plus/test';
import {
  chartAssetCandidatesInFolder,
  chartAssetLookupFolders,
  chartAudioFallbackPaths,
  chartAudioPathsInFolder,
  chartImageFallbackPaths,
  chartStillImageFallbackPaths,
  isChartVideoPath,
  joinChartPathWAVPrefix,
  resolveChartAssetKey,
  resolveChartAudioKey,
  resolveChartBGAKey,
} from './asset-resolution.ts';

/** A case-insensitive lookup over `paths`, recording each candidate asked for. */
function files(...paths: string[]) {
  const byLower = new Map(paths.map((path) => [path.toLowerCase(), path]));
  const asked: string[] = [];
  const lookup = (candidate: string) => {
    asked.push(candidate);
    return byLower.get(candidate.toLowerCase());
  };
  return { lookup, asked };
}

describe('chartAssetLookupFolders', () => {
  test('adds the parent folder for a chart in a sub-folder', () => {
    expect(chartAssetLookupFolders('song/extra/7key.bms')).toEqual(['song/extra/7key.bms', 'song/7key.bms']);
    expect(chartAssetLookupFolders('song/7key.bms')).toEqual(['song/7key.bms']);
    expect(chartAssetLookupFolders('7key.bms')).toEqual(['7key.bms']);
  });
});

describe('chartAssetCandidatesInFolder', () => {
  test('joins the folder, then the top, then the file name in both', () => {
    expect(chartAssetCandidatesInFolder('song/7key.bms', 'wav\\kick.wav')).toEqual([
      'song/wav/kick.wav',
      'wav/kick.wav',
      'song/kick.wav',
      'kick.wav',
    ]);
    expect(chartAssetCandidatesInFolder('song/7key.bms', 'kick.wav')).toEqual(['song/kick.wav', 'kick.wav']);
    expect(chartAssetCandidatesInFolder('7key.bms', 'kick.wav')).toEqual(['kick.wav']);
  });

  test('looks nothing up for a malicious path', () => {
    expect(chartAssetCandidatesInFolder('song/7key.bms', '../../etc/passwd')).toEqual([]);
  });
});

describe('sound names', () => {
  test('try the named file, then the other codecs', () => {
    expect(chartAudioFallbackPaths('kick.WAV')).toEqual([
      'kick.WAV',
      'kick.opus',
      'kick.ogg',
      'kick.oga',
      'kick.mp3',
      'kick.m4a',
    ]);
    expect(chartAudioFallbackPaths('dir.v2/piano')).toEqual([
      'dir.v2/piano',
      'dir.v2/piano.opus',
      'dir.v2/piano.ogg',
      'dir.v2/piano.oga',
      'dir.v2/piano.mp3',
      'dir.v2/piano.wav',
      'dir.v2/piano.m4a',
    ]);
  });

  test('join #PATH_WAV unless the path already has it', () => {
    expect(joinChartPathWAVPrefix('wav', 'kick.wav')).toBe('wav/kick.wav');
    expect(joinChartPathWAVPrefix('wav\\', 'wav/kick.wav')).toBeUndefined();
    expect(joinChartPathWAVPrefix('  ', 'kick.wav')).toBeUndefined();
    expect(joinChartPathWAVPrefix(undefined, 'kick.wav')).toBeUndefined();
    expect(chartAudioPathsInFolder('kick.ogg', 'wav/').slice(0, 4)).toEqual([
      'wav/kick.ogg',
      'kick.ogg',
      'wav/kick.opus',
      'kick.opus',
    ]);
  });
});

describe('image names', () => {
  test('try a still image as named, then other still formats', () => {
    expect(chartImageFallbackPaths('bg.bmp')).toEqual(['bg.bmp', 'bg.webp', 'bg.png', 'bg.jpg', 'bg.jpeg', 'bg.gif']);
    expect(chartImageFallbackPaths('noext')).toEqual(['noext']);
    expect(chartStillImageFallbackPaths('a')).toHaveLength(6);
  });

  test('put a browser-native re-encode before a video the browser cannot play', () => {
    expect(chartImageFallbackPaths('bga.mp4').slice(0, 3)).toEqual(['bga.mp4', 'bga.webm', 'bga.m4v']);
    expect(chartImageFallbackPaths('bga.mpg').slice(0, 5)).toEqual([
      'bga.mp4',
      'bga.webm',
      'bga.m4v',
      'bga.mpg',
      'bga.mov',
    ]);
    expect(chartImageFallbackPaths('bga.m1v').slice(0, 5)).toEqual([
      'bga.mp4',
      'bga.webm',
      'bga.m4v',
      'bga.m1v',
      'bga.mov',
    ]);
    expect(isChartVideoPath('a.WMV')).toBe(true);
    expect(isChartVideoPath('a.m1v')).toBe(true);
    expect(isChartVideoPath('a.M2V')).toBe(true);
    expect(isChartVideoPath('a.png')).toBe(false);
  });
});

describe('resolveChartAssetKey', () => {
  test('finds a file without case, beside the chart before the parent folder', () => {
    const { lookup } = files('song/back.png', 'song/extra/BACK.PNG');
    expect(resolveChartAssetKey('song/extra/7key.bms', 'back.png', lookup)).toBe('song/extra/BACK.PNG');
    expect(resolveChartAssetKey('song/other/7key.bms', 'back.png', lookup)).toBe('song/back.png');
    expect(resolveChartAssetKey('song/7key.bms', 'missing.png', lookup)).toBeUndefined();
  });

  test('asks for each candidate once', () => {
    const { lookup, asked } = files();
    resolveChartAssetKey('song/extra/7key.bms', 'kick.wav', lookup);
    expect(new Set(asked).size).toBe(asked.length);
  });
});

describe('resolveChartAudioKey', () => {
  test('tries every codec in the chart folder before the parent', () => {
    const { lookup } = files('song/kick.wav', 'song/extra/kick.ogg');
    expect(resolveChartAudioKey('song/extra/7key.bms', 'kick.wav', lookup)).toBe('song/extra/kick.ogg');
  });

  test('tries the #PATH_WAV form first', () => {
    const { lookup } = files('song/wav/kick.wav', 'song/kick.wav');
    expect(resolveChartAudioKey('song/7key.bms', 'kick.wav', lookup, { pathPrefix: 'wav/' })).toBe('song/wav/kick.wav');
    expect(resolveChartAudioKey('song/7key.bms', 'kick.wav', lookup)).toBe('song/kick.wav');
  });

  test('passes over what the lookup rejects', () => {
    const { lookup } = files('song/kick.wav', 'song/kick.ogg');
    const rejectingWAV = (candidate: string) => (candidate.endsWith('.wav') ? undefined : lookup(candidate));
    expect(resolveChartAudioKey('song/7key.bms', 'kick.wav', rejectingWAV)).toBe('song/kick.ogg');
    expect(resolveChartAudioKey('song/7key.bms', '../kick.wav', lookup)).toBeUndefined();
  });
});

describe('resolveChartBGAKey', () => {
  test('names the path a video resolved as', () => {
    const { lookup } = files('song/bga.mp4', 'song/bga.mpg');
    expect(resolveChartBGAKey('song/7key.bms', 'bga.mpg', lookup)).toEqual({ key: 'song/bga.mp4', path: 'bga.mp4' });
  });

  test('finds an MPEG elementary stream under its own name and as the stand-in of another video', () => {
    const { lookup } = files('song/bga.m1v', 'song/movie.m2v');
    expect(resolveChartBGAKey('song/7key.bms', 'bga.m1v', lookup)).toEqual({ key: 'song/bga.m1v', path: 'bga.m1v' });
    expect(resolveChartBGAKey('song/7key.bms', 'movie.mpg', lookup)).toEqual({
      key: 'song/movie.m2v',
      path: 'movie.m2v',
    });
  });

  test('tries every video name in both folders before a still image', () => {
    const { lookup } = files('song/extra/bga.png', 'song/bga.wmv');
    expect(resolveChartBGAKey('song/extra/7key.bms', 'bga.mpg', lookup)).toEqual({
      key: 'song/bga.wmv',
      path: 'bga.wmv',
    });
    const { lookup: stillOnly } = files('song/extra/bga.png');
    expect(resolveChartBGAKey('song/extra/7key.bms', 'bga.mpg', stillOnly)).toEqual({
      key: 'song/extra/bga.png',
      path: 'bga.png',
    });
  });
});
