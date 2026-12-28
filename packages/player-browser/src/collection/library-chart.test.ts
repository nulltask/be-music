import { expect, test } from 'vite-plus/test';
import type { BrowserDroppedFile } from './dropped-file.ts';
import { listChartPaths, splitDroppedArchives } from './library-chart.ts';

const file = (name: string, webkitRelativePath = '') => ({ name, webkitRelativePath }) as BrowserDroppedFile;

test('listChartPaths keeps the chart files in the order the library lists them', () => {
  expect(listChartPaths(['song/b.bms', 'song/bgm.wav', 'song/い.bme', 'song/a.bmson', 'song/あ.bms'])).toEqual([
    'song/a.bmson',
    'song/b.bms',
    'song/あ.bms',
    'song/い.bme',
  ]);
});

test('splitDroppedArchives reads a dropped ZIP on its own and one inside a folder with the folder', () => {
  const files = [file('pack.ZIP'), file('a.bms', 'song/a.bms'), file('inner.zip', 'song/inner.zip')];
  expect(splitDroppedArchives(files)).toEqual({ archives: [files[0]], loose: [files[1], files[2]], label: 'song' });
});

test('splitDroppedArchives names loose files of several folders together', () => {
  expect(splitDroppedArchives([file('a.bms', 'one/a.bms'), file('b.bms', 'two/b.bms')]).label).toBe('Dropped files');
  expect(splitDroppedArchives([]).label).toBe('Dropped files');
});
