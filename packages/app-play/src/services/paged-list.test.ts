import { describe, expect, test, vi } from 'vite-plus/test';
import { LIST_RETRY_MS, PagedList, RetryLaterError, StaleCursorError } from './paged-list.ts';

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
  'rejects a continuation with snapshot %s before committing any rows, and starts over',
  async (snapshotId) => {
    const list = new PagedList('test', false, (item: string) => item);
    const deps = { now: () => 0, warn: vi.fn() };
    const { signal } = new AbortController();
    const provider = {
      list: vi
        .fn()
        .mockResolvedValueOnce({ items: ['first'], snapshotId: 'original', nextCursor: 'c1' })
        .mockResolvedValueOnce({ items: ['second'], snapshotId })
        .mockResolvedValueOnce({ items: ['new', 'first'], snapshotId: 'changed' }),
    };
    await list.readDirectory(provider, deps, signal);
    expect(provider.list).toHaveBeenCalledWith({}, signal);
    expect(await list.readDirectory(provider, deps, signal)).toBeUndefined();
    expect(provider.list).toHaveBeenLastCalledWith({ cursor: 'c1', snapshotId: 'original' }, signal);
    expect(list.items).toEqual(['first']);
    expect(list).toMatchObject({ stale: false, failed: false, hasMore: true, complete: false });
    await list.readDirectory(provider, deps, signal);
    expect(provider.list).toHaveBeenLastCalledWith({}, signal);
    expect(list.items).toEqual(['new', 'first']);
    expect(list.complete).toBe(true);
  },
);

describe('a list whose service changes while it is read', () => {
  /** A service of `rows`, two to a page, whose cursors end with every {@link change}. */
  function service(rows: string[]) {
    let generation = 0;
    let now = 0;
    const reads: string[] = [];
    const list = new PagedList('test', false, (item: string) => item);
    const deps = { now: () => now, warn: vi.fn() };
    const read = async (cursor: string | undefined) => {
      reads.push(cursor ?? 'start');
      const [of, offset] = (cursor ?? `${generation}:0`).split(':').map(Number) as [number, number];
      if (of !== generation) throw new StaleCursorError('changed');
      const next = offset + 2;
      return { items: rows.slice(offset, next), ...(next < rows.length ? { nextCursor: `${of}:${next}` } : {}) };
    };
    return {
      list,
      reads,
      /** Reads on as a player at the end of the list does; whether it could. */
      more: async () => {
        if (!list.canRead(now)) return false;
        await list.read(read, deps);
        return true;
      },
      change: (next: string[] = rows) => {
        rows = next;
        generation++;
      },
      wait: (ms: number) => (now += ms),
    };
  }

  test('keeps every row in its place while it is read again, and lists none twice', async () => {
    const { list, more, change } = service(['f', 'e', 'd', 'c', 'b', 'a']);
    await more();
    await more();
    expect(list.items).toEqual(['f', 'e', 'd', 'c']);
    // One came, and one of those listed has gone.
    change(['g', 'f', 'd', 'c', 'b', 'a']);
    const seen: string[] = [];
    while (!list.complete) {
      expect(await more()).toBe(true);
      seen.push(list.items.join(''));
    }
    expect(seen).toEqual(['fedc', 'gfedc', 'gfdc', 'gfdcba']);
  });

  test('drops the rows that have gone once the new list ends', async () => {
    const { list, more, change } = service(['f', 'e', 'd', 'c', 'b', 'a']);
    await more();
    await more();
    change(['f', 'e']);
    await more();
    expect(list.items).toEqual(['f', 'e', 'd', 'c']);
    await more();
    expect(list.items).toEqual(['f', 'e']);
    expect(list.complete).toBe(true);
    expect(await more()).toBe(false);
  });

  test('starts over at once, but not in a loop when it gets no further', async () => {
    const { list, more, change, wait, reads } = service(['f', 'e', 'd', 'c', 'b', 'a']);
    await more();
    /** Reads on until the list waits, changing it after every page. */
    const untilItWaits = async () => {
      reads.length = 0;
      do change();
      while (await more());
      return reads.length;
    };
    // Refused, begun again at once, refused.
    expect(await untilItWaits()).toBe(3);
    for (const ms of [LIST_RETRY_MS, 2 * LIST_RETRY_MS, 4 * LIST_RETRY_MS]) {
      wait(ms - 1);
      expect(await untilItWaits()).toBe(0);
      wait(1);
      expect(await untilItWaits()).toBe(2);
    }
    expect(list.items).toEqual(['f', 'e']);
    wait(8 * LIST_RETRY_MS);
    // Left alone, it gets past the rows it had, so the next change is a new one.
    while (list.items.length < 4) await more();
    expect(await untilItWaits()).toBeGreaterThan(2);
  });
});
