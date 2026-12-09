import { describe, expect, it } from 'vite-plus/test';
import type { CatalogEntry } from '@be-music/registry-schema';
import type { LibraryChart } from '@be-music/player-scene-model';
import {
  catalogReleaseEntries,
  EMBED_CATALOG_MAX_RELEASES,
  orderChartsByFolder,
  readCatalogReleases,
} from './catalog-releases.ts';

const entry = (releaseId: string, position?: number): CatalogEntry => ({
  trackId: '00000000-0000-4000-8000-000000000001',
  distributionId: '00000000-0000-4000-8000-000000000002',
  releaseId,
  manifestURL: `https://registry.example/${releaseId}/manifest`,
  manifestDigest: `sha256:${'0'.repeat(64)}`,
  title: `Title ${releaseId}`,
  artist: 'Artist',
  publisher: { id: '00000000-0000-4000-8000-000000000003', kind: 'artist', name: 'Artist' },
  ...(position === undefined ? {} : { position }),
});

const chart = (chartPath: string) => ({ id: chartPath, chartPath }) as LibraryChart;

describe('catalogReleaseEntries', () => {
  it("reads each release once, in a Compilation's order, up to the most an embed reads", () => {
    expect(catalogReleaseEntries([entry('b', 1), entry('a', 0), entry('b', 2)]).map((e) => e.releaseId)).toEqual([
      'a',
      'b',
    ]);
    expect(catalogReleaseEntries([entry('x'), entry('y')]).map((e) => e.releaseId)).toEqual(['x', 'y']);
    const many = Array.from({ length: EMBED_CATALOG_MAX_RELEASES + 5 }, (_, index) => entry(`r${index}`));
    expect(catalogReleaseEntries(many)).toHaveLength(EMBED_CATALOG_MAX_RELEASES);
  });
});

describe('readCatalogReleases', () => {
  it('reads every release into its own folder, leaving out and reporting one that fails', async () => {
    const progress: Array<[number, number]> = [];
    const result = await readCatalogReleases('https://registry.example/catalog', {
      readCatalog: async () => ({ target: { name: 'Mix' }, entries: [entry('b', 1), entry('a', 0), entry('c', 2)] }),
      readRelease: async (url) => {
        if (url.includes('/c/')) throw new Error('no supported profile');
        const id = url.split('/').at(-2)!;
        return { folder: `Registry/${id}`, files: [{ name: `${id}.bms` } as never] };
      },
      onProgress: (done, total) => progress.push([done, total]),
    });
    expect(result.name).toBe('Mix');
    expect(result.folders).toEqual(['Registry/a', 'Registry/b']);
    expect(result.files).toHaveLength(2);
    expect(result.failures).toEqual([{ title: 'Title c', reason: 'no supported profile' }]);
    expect(result.omitted).toBe(0);
    expect(progress[0]).toEqual([0, 3]);
    expect(progress.at(-1)).toEqual([3, 3]);
  });

  it('throws when no release can be read', async () => {
    await expect(
      readCatalogReleases('https://registry.example/catalog', {
        readCatalog: async () => ({ target: { name: 'Mix' }, entries: [entry('a')] }),
        readRelease: async () => {
          throw new Error('HTTP 404');
        },
      }),
    ).rejects.toThrow('HTTP 404');
  });
});

describe('orderChartsByFolder', () => {
  it("orders charts by their release's folder, keeping each release's own order, unknown ones last", () => {
    const charts = [chart('B/x.bms'), chart('Z/q.bms'), chart('A/2.bms'), chart('A/1.bms'), chart('AB/y.bms')];
    expect(orderChartsByFolder(charts, ['A', 'B']).map((c) => c.chartPath)).toEqual([
      'A/2.bms',
      'A/1.bms',
      'B/x.bms',
      'Z/q.bms',
      'AB/y.bms',
    ]);
  });
});
