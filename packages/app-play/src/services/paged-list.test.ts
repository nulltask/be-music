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
