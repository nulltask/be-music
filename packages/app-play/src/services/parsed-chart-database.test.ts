import { IDBFactory as FakeIDBFactory } from 'fake-indexeddb';
import { describe, expect, test } from 'vite-plus/test';
import { createIndexedDBParsedChartCache, parsedChartBuildStamp } from './parsed-chart-database.ts';

describe('parsedChartBuildStamp', () => {
  test('joins the source revision and the build time', () => {
    expect(parsedChartBuildStamp({ revision: '0123abcd', builtAt: '2026-11-08T00:00:00.000Z' })).toBe(
      '0123abcd@2026-11-08T00:00:00.000Z',
    );
  });

  test('keeps the build time when the revision is unknown', () => {
    expect(parsedChartBuildStamp({ revision: 'unknown', builtAt: '2026-11-08T00:00:00.000Z' })).toBe(
      '@2026-11-08T00:00:00.000Z',
    );
  });

  test('is empty without build info', () => {
    expect(parsedChartBuildStamp(undefined)).toBe('');
    expect(parsedChartBuildStamp({ revision: 'unknown', builtAt: '' })).toBe('');
  });
});

describe('createIndexedDBParsedChartCache', () => {
  test('caches nothing without IndexedDB or a build stamp', () => {
    expect(createIndexedDBParsedChartCache('stamp', undefined)).toBeUndefined();
    expect(createIndexedDBParsedChartCache('', {} as IDBFactory)).toBeUndefined();
  });

  test('misses every lookup and keeps nothing when the database cannot be opened', async () => {
    const factory = {
      open: () => {
        throw new Error('blocked by the browser');
      },
    } as unknown as IDBFactory;
    const cache = createIndexedDBParsedChartCache('stamp', factory)!;
    expect(await cache.get('abc:bms')).toBeUndefined();
    expect(await cache.getMany!(['abc:bms', 'def:pms'])).toEqual([undefined, undefined]);
    await expect(cache.set('abc:bms', {} as never)).resolves.toBeUndefined();
  });

  test('keeps to its own build once a newer one has taken the store over in another tab', async () => {
    const factory = new FakeIDBFactory();
    const parsedBy = (build: string) => ({ build }) as never;
    const written = () => new Promise((resolve) => setTimeout(resolve, 20));
    const older = createIndexedDBParsedChartCache('older', factory)!;
    await older.set('a:bms', parsedBy('older'));
    await written();
    expect(await older.getMany!(['a:bms', 'b:bms'])).toEqual([{ build: 'older' }, undefined]);

    const newer = createIndexedDBParsedChartCache('newer', factory)!;
    expect(await newer.get('a:bms')).toBeUndefined();
    await older.set('a:bms', parsedBy('older'));
    await newer.set('b:bms', parsedBy('newer'));
    await written();
    expect(await newer.getMany!(['a:bms', 'b:bms'])).toEqual([undefined, { build: 'newer' }]);
    expect(await older.get('b:bms')).toBeUndefined();
    // The next visit of the newer build finds what it kept, and nothing of the older one's.
    const next = createIndexedDBParsedChartCache('newer', factory)!;
    expect(await next.getMany!(['a:bms', 'b:bms'])).toEqual([undefined, { build: 'newer' }]);
  });
});
