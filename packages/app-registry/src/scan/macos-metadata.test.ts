import { expect, test } from 'vite-plus/test';
import { isMacOSMetadata } from './macos-metadata.ts';

test.each([
  '._a.bms',
  'song/._kick.wav',
  'pack/._song.zip',
  '__MACOSX/song/._a.bms',
  '__MACOSX/a.bms',
  'pack/__MACOSX/a.bms',
  'song\\._a.bms',
  '.DS_Store',
  'song/.DS_Store',
])('%s is metadata macOS wrote', (path) => {
  expect(isMacOSMetadata(path)).toBe(true);
});

test.each([
  'a.bms',
  '.a.bms',
  '_a.bms',
  '.._a.bms',
  'a._b.bms',
  'song._/a.bms',
  // Only the file's own name counts: a folder may be called anything.
  '._song/a.bms',
  '__MACOSX.bms',
  'my__MACOSX/a.bms',
  '__macosx/a.bms',
  'a.DS_Store',
])('%s is a file of the author', (path) => {
  expect(isMacOSMetadata(path)).toBe(false);
});
