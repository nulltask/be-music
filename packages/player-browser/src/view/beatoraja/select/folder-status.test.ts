import type { LibraryChart, LibraryFolder } from '@be-music/player-scene-model';
import { describe, expect, test, vi } from 'vite-plus/test';
import { makeChart } from '../../../session/select/test-support.ts';
import { countFolderStatus, FolderStatusCache, type FolderChartRecord } from './folder-status.ts';

const chart = (id: string, overrides: Partial<LibraryChart> = {}): LibraryChart => ({
  ...makeChart(id, 'pack'),
  totalNotes: 100,
  ...overrides,
});
const folder = (charts: LibraryChart[], folders?: LibraryFolder[]) =>
  ({ label: 'Pack', charts, ...(folders !== undefined ? { folders } : {}) }) as unknown as LibraryFolder;

const RECORDS: Readonly<Record<string, FolderChartRecord>> = {
  a: { lamp: 'HARD', exScore: 200 },
  b: { lamp: 'FAILED', exScore: 100 },
};
const recordOf = ({ id }: LibraryChart) => RECORDS[id];

describe('countFolderStatus', () => {
  test('counts the charts by lamp and by rank, those of inner folders too, each once', () => {
    const shared = chart('a');
    const status = countFolderStatus(folder([shared, chart('b')], [folder([shared, chart('c')])]), 'ALL', recordOf);
    expect(status.lamps).toMatchObject({ total: 3, lamps: { HARD: 1, FAILED: 1, NO_PLAY: 1 } });
    // 200 of 200 points, 100 of them (13.5 27ths), and a chart never played.
    expect([status.ranks[27], status.ranks[13], status.ranks[0]]).toEqual([1, 1, 1]);
  });

  test('leaves out the charts the MODE filter hides', () => {
    const five = chart('b', { ...makeChart('b', 'pack', { channels: ['11'] }) });
    expect(countFolderStatus(folder([chart('a'), five]), 'KEYS_7', recordOf).lamps.total).toBe(1);
  });
});

test('FolderStatusCache counts again only for another folder, filter or revision', () => {
  const read = vi.fn(recordOf);
  const cache = new FolderStatusCache();
  const pack = folder([chart('a')]);
  const first = cache.read(pack, 'ALL', 1, read);
  expect(cache.read(pack, 'ALL', 1, read)).toBe(first);
  expect(read).toHaveBeenCalledTimes(1);
  cache.read(pack, 'ALL', 2, read);
  cache.read(pack, 'KEYS_7', 2, read);
  cache.read(folder([chart('a')]), 'KEYS_7', 2, read);
  expect(read).toHaveBeenCalledTimes(4);
});

describe('the counts of the folders on the list', () => {
  const many = (size: number) => folder(Array.from({ length: size }, (_, index) => chart(`${index}`)));

  test('are made once per list and filter', () => {
    const read = vi.fn(recordOf);
    const cache = new FolderStatusCache();
    const pack = folder([chart('a')]);
    const first = cache.readListed(pack, 'ALL', read);
    expect(first?.lamps.lamps.HARD).toBe(1);
    expect(cache.readListed(pack, 'ALL', read)).toBe(first);
    expect(read).toHaveBeenCalledTimes(1);
    cache.startList();
    expect(cache.readListed(pack, 'ALL', read)).not.toBe(first);
    cache.readListed(pack, 'KEYS_7', read);
    expect(read).toHaveBeenCalledTimes(3);
  });

  test('are spread over the frames, the counts of the list before standing in', () => {
    const cache = new FolderStatusCache();
    const [large, small] = [many(2000), folder([], [folder([chart('b')])])];
    cache.startFrame();
    expect(cache.readListed(large, 'ALL', recordOf)?.lamps.total).toBe(2000);
    expect(cache.readListed(small, 'ALL', recordOf)).toBeUndefined();
    cache.startFrame();
    const counted = cache.readListed(small, 'ALL', recordOf);
    expect(counted?.lamps.total).toBe(1);
    cache.startList();
    cache.startFrame();
    cache.readListed(large, 'ALL', recordOf);
    expect(cache.readListed(small, 'ALL', recordOf)).toBe(counted);
  });

  test("take the focused folder's", () => {
    const cache = new FolderStatusCache();
    const pack = folder([chart('a')]);
    const focused = cache.read(pack, 'ALL', 1, recordOf);
    expect(cache.readListed(pack, 'ALL', recordOf)).toBe(focused);
  });
});
