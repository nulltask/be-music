import { expect, test } from 'vite-plus/test';
import { withoutArchives } from './skipped-archives.ts';

const files = (...paths: string[]) => paths.map((path) => ({ path }));

test('leaves the archives out of a folder with a chart', () => {
  expect(
    withoutArchives(files('song/a.bms', 'song/old/v1.rar', 'song/kick.wav', 'song/SRC.7Z', 'song/notes.lzh')),
  ).toEqual({
    files: files('song/a.bms', 'song/kick.wav'),
    skipped: ['song/old/v1.rar', 'song/SRC.7Z', 'song/notes.lzh'],
  });
});

test('refuses archives without a chart outside them', () => {
  expect(withoutArchives(files('night.rar'))).toEqual({ refused: 'night.rar' });
  expect(withoutArchives(files('song/readme.txt', 'song/night.lzh', 'song/b.rar'))).toEqual({
    refused: 'song/night.lzh',
  });
});

test('keeps every file when there is no archive, and a ZIP within a folder', () => {
  expect(withoutArchives(files('kick.wav', 'rar.txt', 'extra/src.zip'))).toEqual({
    files: files('kick.wav', 'rar.txt', 'extra/src.zip'),
    skipped: [],
  });
  expect(withoutArchives([])).toEqual({ files: [], skipped: [] });
});
