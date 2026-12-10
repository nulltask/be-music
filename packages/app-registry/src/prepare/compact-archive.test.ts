import { describe, expect, test } from 'vite-plus/test';
import { compactArchiveFiles } from './compact-archive.ts';

const source = (path: string, sha256: string, size = 10) => ({ path, sha256, size });
const ogg = { sha256: 'o'.repeat(64), size: 4, mediaType: 'audio/ogg', url: 'o' };
const png = { sha256: 'p'.repeat(64), size: 5, mediaType: 'image/png', url: 'p' };

describe('compactArchiveFiles', () => {
  test('replaces each converted file by what it became, under its new extension', () => {
    const files = [source('song/a.bms', 'a'), source('song/kick.wav', 'k'), source('song/bg.BMP', 'b')];
    expect(
      compactArchiveFiles(
        files,
        new Map([
          ['k', ogg],
          ['b', png],
        ]),
      ),
    ).toEqual([
      files[0],
      { path: 'song/kick.ogg', sha256: ogg.sha256, size: 4 },
      { path: 'song/bg.png', sha256: png.sha256, size: 5 },
    ]);
  });

  test('keeps a file as uploaded where its new name is taken, in any case', () => {
    const files = [
      source('kick.wav', 'k'),
      source('KICK.OGG', 'x'),
      source('snare.wav', 's'),
      source('snare.flac', 'f'),
    ];
    const converted = new Map([
      ['k', ogg],
      ['s', ogg],
      ['f', ogg],
    ]);
    // The first of two sounds of one stem takes the name; the second stays as it was.
    expect(compactArchiveFiles(files, converted).map((file) => file.path)).toEqual([
      'kick.wav',
      'KICK.OGG',
      'snare.ogg',
      'snare.flac',
    ]);
  });

  test('keeps a file it converts to no listed type or that has no extension', () => {
    const files = [source('bga.mpg', 'v'), source('README', 'r')];
    const converted = new Map([
      ['v', { ...ogg, mediaType: 'video/webm' }],
      ['r', ogg],
    ]);
    expect(compactArchiveFiles(files, converted)).toEqual(files);
  });
});
