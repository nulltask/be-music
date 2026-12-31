import { describe, expect, test } from 'vite-plus/test';
import { chartFolders, runBatch, type BulkItem } from './bulk.ts';

describe('chartFolders', () => {
  test('keeps difficulties together and assigns assets to the closest chart directory', () => {
    const paths = [
      'pack/readme.txt',
      'pack/A/sounds/x.wav',
      'pack/A/easy.BMS',
      'pack/A/hard.bme',
      'pack/A/sub/chart.bmson',
      'pack/A/sub/img/a.png',
      'pack/AA/file.wav',
      'pack/disc/B/song.pms',
    ];
    const groups = chartFolders(paths.map((path, index) => ({ path, index })));
    expect(groups).toEqual([
      {
        folder: 'pack/A',
        files: [
          { path: 'sounds/x.wav', index: 1 },
          { path: 'easy.BMS', index: 2 },
          { path: 'hard.bme', index: 3 },
        ],
      },
      {
        folder: 'pack/A/sub',
        files: [
          { path: 'chart.bmson', index: 4 },
          { path: 'img/a.png', index: 5 },
        ],
      },
      { folder: 'pack/disc/B', files: [{ path: 'song.pms', index: 7 }] },
    ]);
  });
  test('handles root charts, single tracks and missing charts', () => {
    const split = (...paths: string[]) => chartFolders(paths.map((path) => ({ path }))).map((group) => group.folder);
    expect(split('a.bml', 'x/a.N2S', 'a.wav')).toEqual(['.', 'x']);
    expect(split('a.bms', 'b.bme')).toEqual(['.']);
    expect(split('pack.bms/audio.wav', 'cover.png', 'a.constructor')).toEqual([]);
  });
});

test('continues after a failure, pauses, and retries only unfinished registrations with their draft ids', async () => {
  const items: BulkItem<string>[] = ['a', 'b', 'c', 'd'].map((folder) => ({ folder, files: [folder] }));
  const sent: string[] = [];
  expect(
    await runBatch(items, async (item) => {
      sent.push(item.folder);
      item.draftId = item.folder + '-id';
      if (item.folder === 'a') return { error: 'failed', detail: 'HTTP 503' };
      return item.folder === 'c' ? 'paused' : 'submitted';
    }),
  ).toBe('paused');
  expect(sent).toEqual(['a', 'b', 'c']);
  expect(items[1]?.files).toEqual([]);
  expect(items[0]?.detail).toBe('HTTP 503');
  expect(items[0]?.files).toEqual(['a']);
  expect(
    await runBatch(items, async (item) => {
      sent.push(item.draftId ?? item.folder);
      return item.folder === 'd' ? { error: 'failed' } : 'submitted';
    }),
  ).toBe('failed');
  expect(items[0]?.detail).toBeUndefined();
  expect(sent.slice(3)).toEqual(['a-id', 'c-id', 'd']);
  expect(
    await runBatch(items, async (item) => {
      expect(item.folder).toBe('d');
      return 'submitted';
    }),
  ).toBe('done');
});
