import { distributionPathCollisionKey } from '@be-music/registry-schema';
import { describe, expect, test } from 'vite-plus/test';
import { splitByDeclaredBytes, uploadPathClashes, uploadPathProblems } from './upload-paths.ts';

describe('uploadPathProblems', () => {
  test('accepts paths a BMS can hold', () => {
    expect(uploadPathProblems(['song/a.bms', 'song/a.wav'])).toEqual([]);
  });

  test('names a path no distribution takes and one that collides with an earlier one', () => {
    const problems = uploadPathProblems(['../a.bms', 'song/a.wav', 'song/A.WAV']);
    expect(problems.map(({ path }) => path)).toEqual(['../a.bms', 'song/A.WAV']);
    expect(problems[1]!.message).toBe('collides with "song/a.wav"');
  });
});

describe('uploadPathClashes', () => {
  const stored = (path: string) => ({ path, pathKey: distributionPathCollisionKey(path) });

  test('names a path that differs from a stored one by case alone, and not the same path', () => {
    expect(uploadPathClashes([stored('song/a.wav'), stored('song/b.wav')], ['song/A.wav', 'song/b.wav'])).toEqual([
      { path: 'song/A.wav', message: 'collides with "song/a.wav"' },
    ]);
  });
});

describe('splitByDeclaredBytes', () => {
  const file = (path: string, size: number) => ({ path, size });

  test('defers what does not fit, and still takes a smaller file after it', () => {
    const files = [file('a', 6), file('b', 6), file('c', 4)];
    expect(splitByDeclaredBytes(files, 10)).toEqual({ within: [files[0], files[2]], deferred: ['b'] });
  });

  test('always takes the first file', () => {
    expect(splitByDeclaredBytes([file('a', 99), file('b', 0)], 10)).toEqual({
      within: [file('a', 99)],
      deferred: ['b'],
    });
  });
});
