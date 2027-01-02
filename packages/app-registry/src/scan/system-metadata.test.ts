import { expect, test } from 'vite-plus/test';
import { isSystemMetadata } from './system-metadata.ts';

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
  'Thumbs.db',
  'song/bga/thumbs.DB',
  'song/ehthumbs_vista.db',
  'song/Desktop.ini',
  '$RECYCLE.BIN/S-1-5/a.bms',
  'System Volume Information/a.wav',
  'song/a.bms:Zone.Identifier',
])('%s is metadata the system wrote', (path) => {
  expect(isSystemMetadata(path)).toBe(true);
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
  'song/readme.txt',
  'song/config.ini',
  'song/my thumbs.db',
  'desktop.ini/a.bms',
])('%s is a file of the author', (path) => {
  expect(isSystemMetadata(path)).toBe(false);
});
