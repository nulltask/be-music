import { describe, expect, test, vi } from 'vite-plus/test';
import { LIST_RETRY_MS, PagedList, RetryLaterError } from './paged-list.ts';

describe('PagedList', () => {
  const list = () => new PagedList('The list', false, (item: string) => item);

  test('reads page after page, each item once, until the last', async () => {
    const paged = list();
    const deps = { now: () => 0, warn: vi.fn() };
    await paged.read(async () => ({ items: ['a', 'b'], nextCursor: 'c1' }), deps);
    expect(paged).toMatchObject({ hasMore: true, complete: false });
    const read = vi.fn(async () => ({ items: ['b', 'c'] }));
    await paged.read(read, deps);
    expect(read).toHaveBeenCalledWith('c1');
    expect(paged.items).toEqual(['a', 'b', 'c']);
    expect(paged).toMatchObject({ hasMore: false, complete: true });
    expect(paged.canRead(0)).toBe(false);
  });

  test('waits after a failure, for as long as the service asked', async () => {
    const paged = list();
    const deps = { now: () => 1000, warn: vi.fn() };
    await paged.read(() => Promise.reject(new Error('down')), deps);
    expect(deps.warn).toHaveBeenCalledWith('The list could not be read', expect.any(Error));
    expect(paged.failed).toBe(true);
    expect(paged.canRead(1000 + LIST_RETRY_MS - 1)).toBe(false);
    expect(paged.canRead(1000 + LIST_RETRY_MS)).toBe(true);
    await paged.read(() => Promise.reject(new RetryLaterError(60_000)), deps);
    expect(paged.canRead(60_999)).toBe(false);
    expect(paged.canRead(61_000)).toBe(true);
    await paged.read(async () => ({ items: ['a'] }), deps);
    expect(paged.failed).toBe(false);
  });
});

test('keeps the first occurrence per key and stops on cyclic cursors without committing that page', async () => {
  const list = new PagedList('test', false, (item: string) => item[0]!);
  const deps = { now: () => 0, warn: vi.fn() };
  await list.read(async () => ({ items: ['a1', 'a2'], nextCursor: 'one' }), deps);
  await list.read(async () => ({ items: ['a3', 'b1', 'b2'], nextCursor: 'two' }), deps);
  await list.read(async () => ({ items: ['c'], nextCursor: 'one' }), deps);
  expect(list.items).toEqual(['a1', 'b1']);
  expect(list.stale).toBe(true);
  expect(list.canRead(60000)).toBe(false);
  expect(list.hasMore).toBe(false);
});

test('a cancelled page can retry immediately and a late failure leaves its replacement alone', async () => {
  const list = new PagedList('test', false, (item: string) => item);
  const deps = { now: () => 0, warn: vi.fn() };
  const abort = new AbortController();
  const pending = list.read(
    async () => {
      throw new Error('cancelled');
    },
    deps,
    abort.signal,
  );
  abort.abort();
  expect(list.canRead(0)).toBe(true);
  expect(list.unstarted).toBe(true);
  await list.read(async () => ({ items: ['ok'] }), deps);
  await pending;
  expect(deps.warn).not.toHaveBeenCalled();
  expect(list.failed).toBe(false);
  expect(list.items).toEqual(['ok']);
});

test('indexes each incoming row once across 100,000 entries and keeps earlier snapshots intact', async () => {
  let lookups = 0;
  const list = new PagedList('catalog', false, (id: string) => {
    lookups++;
    return id;
  });
  const deps = { now: () => 0, warn: vi.fn() };
  let first: readonly string[] = [];
  const read = async (cursor?: string) => {
    const offset = Number(cursor ?? 0);
    const items = Array.from({ length: 100 }, (_, i) => String(offset + i));
    return { items, ...(offset < 99900 ? { nextCursor: String(offset + 100) } : {}) };
  };
  for (let page = 0; page < 1000; page++) {
    await list.read(read, deps);
    if (page === 0) first = list.items;
  }
  expect(list.complete).toBe(true);
  expect(list.items).toHaveLength(100_000);
  expect(list.items.at(-1)).toBe('99999');
  expect(first).toHaveLength(100);
  expect(lookups).toBe(100_000);
});

test.each(['changed', undefined])(
  'rejects a continuation with snapshot %s before committing any rows',
  async (snapshotId) => {
    const list = new PagedList('test', false, (item: string) => item);
    const deps = { now: () => 0, warn: vi.fn() };
    const { signal } = new AbortController();
    const provider = {
      list: vi
        .fn()
        .mockResolvedValueOnce({ items: ['first'], snapshotId: 'original', nextCursor: 'c1' })
        .mockResolvedValueOnce({ items: ['second'], snapshotId }),
    };
    await list.readDirectory(provider, deps, signal);
    expect(provider.list).toHaveBeenCalledWith({}, signal);
    expect(await list.readDirectory(provider, deps, signal)).toBeUndefined();
    expect(provider.list).toHaveBeenLastCalledWith({ cursor: 'c1', snapshotId: 'original' }, signal);
    expect(list.items).toEqual(['first']);
    expect(list.stale).toBe(true);
    expect(list.hasMore).toBe(false);
  },
);
