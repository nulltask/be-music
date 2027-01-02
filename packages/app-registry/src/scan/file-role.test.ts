import { expect, test } from 'vite-plus/test';
import { isMediaPath } from './file-role.ts';

test.each(['a.wav', 'a.OGG', 'bga/a.bmp', 'a.mpg'])('%s is media', (path) => expect(isMediaPath(path)).toBe(true));
test.each(['a.bms', 'readme.txt', 'a.sf2', 'song.flp', '._a.wav'])('%s is no media', (path) =>
  expect(isMediaPath(path)).toBe(false),
);
