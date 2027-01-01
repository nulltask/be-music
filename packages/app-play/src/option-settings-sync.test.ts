import { FORMER_DEFAULT_COURSE_TABLE_URLS, readStoredCourseTableURLs } from './course-table-import.ts';
import { LOCAL_OWNER, setLibraryOwner } from './services/library-owner.ts';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import {
  OPTION_SETTINGS_STORAGE_KEY,
  readStoredOptionSettings,
  type OptionSettingsDocument,
} from './option-settings.ts';
import { OptionSettingsSync, RESET_PENDING_KEY } from './option-settings-sync.ts';

function memory(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
    key: (index) => [...values.keys()][index] ?? null,
  };
}
const doc = (updatedAt = 20, gauge: 'HARD' | 'EASY' = 'HARD'): OptionSettingsDocument => ({
  version: 0,
  updatedAt,
  settings: { gauge },
});
const result = (value: unknown) =>
  new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });
/** A server without a document, which takes what it is sent. */
const echo = async (_url: unknown, init?: RequestInit) =>
  init?.method === undefined ? new Response(null, { status: 204 }) : result(JSON.parse(init.body as string));
const methodsOf = (doFetch: { mock: { calls: Parameters<typeof fetch>[] } }) =>
  doFetch.mock.calls.map(([, init]) => init?.method ?? 'GET');
const lastSent = (doFetch: { mock: { calls: Parameters<typeof fetch>[] } }) =>
  JSON.parse(doFetch.mock.calls.at(-1)![1]!.body as string) as OptionSettingsDocument;
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
afterEach(() => vi.useRealTimers());

describe('OptionSettingsSync', () => {
  test('persists locally before the debounce and publishes only the latest edit', async () => {
    vi.useFakeTimers();
    const storage = memory();
    const doFetch = vi.fn<typeof fetch>(async (_url, init) => result(JSON.parse(init?.body as string)));
    const sync = new OptionSettingsSync({ storage, fetch: doFetch });
    sync.save(doc());
    expect(readStoredOptionSettings(storage)?.settings.gauge).toBe('HARD');
    sync.save(doc(21, 'EASY'));
    expect(readStoredOptionSettings(storage)?.settings.gauge).toBe('EASY');
    expect(doFetch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(300);
    await sync.flush();
    expect(doFetch).toHaveBeenCalledTimes(1);
    expect(JSON.parse(doFetch.mock.calls[0]![1]!.body as string).settings.gauge).toBe('EASY');
  });

  test('a late PUT response cannot replace a subsequent local edit', async () => {
    vi.useFakeTimers();
    const storage = memory(),
      first = deferred<Response>();
    const doFetch = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(() => first.promise)
      .mockImplementation(async (_url, init) => result(JSON.parse(init?.body as string)));
    const sync = new OptionSettingsSync({ storage, fetch: doFetch });
    sync.save(doc());
    const sending = sync.flush();
    await vi.advanceTimersByTimeAsync(0);
    sync.save(doc(22, 'EASY'));
    first.resolve(result(doc(21)));
    await sending;
    expect(readStoredOptionSettings(storage)).toMatchObject({ updatedAt: 22, settings: { gauge: 'EASY' } });
    await sync.flush();
    expect(doFetch).toHaveBeenCalledTimes(2);
  });

  test('sends a reset after an in-flight save and suppresses subsequent saves during it', async () => {
    vi.useFakeTimers();
    const storage = memory(),
      first = deferred<Response>();
    storage.setItem('be-music.chart-best-records', 'keep');
    const doFetch = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(async () => result(doc(25)))
      .mockImplementation(echo);
    const sync = new OptionSettingsSync({ storage, fetch: doFetch, now: () => 30 });
    sync.save(doc());
    const sending = sync.flush();
    await vi.advanceTimersByTimeAsync(0);
    sync.save(doc(21, 'EASY'));
    const resetting = sync.reset();
    sync.save(doc(40));
    expect(readStoredOptionSettings(storage)?.settings).toEqual({});
    expect(storage.getItem(RESET_PENDING_KEY)).not.toBeNull();
    first.resolve(result(doc(25)));
    await sending;
    await resetting;
    await vi.advanceTimersByTimeAsync(1000);
    expect(methodsOf(doFetch)).toEqual(['PUT', 'GET', 'PUT']);
    expect(lastSent(doFetch).settings).toEqual({});
    expect(readStoredOptionSettings(storage)?.settings).toEqual({});
    expect(storage.getItem('be-music.chart-best-records')).toBe('keep');
    expect(storage.getItem(RESET_PENDING_KEY)).toBeNull();
  });

  test('reset cancels an unsent debounced save', async () => {
    vi.useFakeTimers();
    const doFetch = vi.fn<typeof fetch>(echo);
    const sync = new OptionSettingsSync({ storage: memory(), fetch: doFetch });
    sync.save(doc());
    await sync.reset();
    await vi.advanceTimersByTimeAsync(1000);
    expect(methodsOf(doFetch)).toEqual(['GET', 'PUT']);
    expect(lastSent(doFetch).settings).toEqual({});
  });

  test('keeps an offline reset marker in local storage and retries it in a new page', async () => {
    const storage = memory();
    const offline = vi.fn<typeof fetch>(async () => {
      throw new Error('offline');
    });
    const first = new OptionSettingsSync({ storage, fetch: offline, now: () => 30 });
    await first.reset();
    expect(storage.getItem(RESET_PENDING_KEY)).not.toBeNull();
    const online = vi.fn<typeof fetch>(echo);
    await new OptionSettingsSync({ storage, fetch: online }).reconcile();
    expect(methodsOf(online)).toEqual(['GET', 'PUT']);
    expect(storage.getItem(RESET_PENDING_KEY)).toBeNull();
  });

  test('sends the edits made after an offline reset with it, over a newer document', async () => {
    vi.useFakeTimers();
    const storage = memory();
    await new OptionSettingsSync({
      storage,
      fetch: async () => {
        throw new Error('offline');
      },
      now: () => 30,
    }).reset();
    const doFetch = vi.fn<typeof fetch>(async (url, init) =>
      init?.method === undefined
        ? result({ version: 0, updatedAt: 500, settings: { hiSpeed: 3, autoPlay: true } })
        : echo(url, init),
    );
    const next = new OptionSettingsSync({ storage, fetch: doFetch });
    next.save(doc(31, 'EASY'));
    await next.flush();
    expect(methodsOf(doFetch)).toEqual(['GET', 'PUT']);
    expect(lastSent(doFetch).settings).toEqual({ gauge: 'EASY' });
    expect(readStoredOptionSettings(storage)?.settings).toEqual({ gauge: 'EASY' });
    expect(readStoredOptionSettings(storage)!.updatedAt).toBeGreaterThan(500);
    expect(lastSent(doFetch).updatedAt).toBeGreaterThan(500);
  });

  test('ignores a remote document stamped with an older version', async () => {
    const storage = memory();
    storage.setItem(OPTION_SETTINGS_STORAGE_KEY, JSON.stringify(doc()));
    await new OptionSettingsSync({
      storage,
      fetch: async () => result({ version: 1, updatedAt: 500, settings: { gauge: 'EASY' } }),
    }).reconcile();
    expect(readStoredOptionSettings(storage)?.settings.gauge).toBe('HARD');
  });

  test('restores a newer remote document before boot', async () => {
    const storage = memory();
    storage.setItem(OPTION_SETTINGS_STORAGE_KEY, JSON.stringify(doc()));
    await new OptionSettingsSync({ storage, fetch: async () => result(doc(21, 'EASY')) }).reconcile();
    expect(readStoredOptionSettings(storage)?.settings.gauge).toBe('EASY');
  });

  test('a remote reset clears settings but preserves records and the next edit advances its revision', async () => {
    vi.useFakeTimers();
    const storage = memory();
    storage.setItem(OPTION_SETTINGS_STORAGE_KEY, JSON.stringify(doc()));
    storage.setItem('be-music.chart-best-records', 'keep');
    const doFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(result({ version: 0, updatedAt: 500, settings: {}, deleted: true }))
      .mockImplementation(async (_url, init) => result(JSON.parse(init?.body as string)));
    const sync = new OptionSettingsSync({ storage, fetch: doFetch });
    await sync.reconcile();
    expect(readStoredOptionSettings(storage)?.settings).toEqual({});
    expect(storage.getItem('be-music.chart-best-records')).toBe('keep');
    const { updatedAt } = readStoredOptionSettings(storage)!;
    expect(updatedAt).toBeGreaterThan(500);
    sync.save(doc(21, 'EASY'));
    await sync.flush();
    expect(readStoredOptionSettings(storage)).toMatchObject({
      updatedAt: updatedAt + 1,
      settings: { gauge: 'EASY' },
    });
  });

  test('does not publish or restore while reset retry is offline', async () => {
    const storage = memory();
    await new OptionSettingsSync({
      storage,
      fetch: async () => {
        throw new Error('offline');
      },
    }).reset();
    const doFetch = vi.fn<typeof fetch>(async () => new Response(null, { status: 503 }));
    await new OptionSettingsSync({ storage, fetch: doFetch }).reconcile();
    expect(methodsOf(doFetch)).toEqual(['GET']);
    expect(storage.getItem(RESET_PENDING_KEY)).not.toBeNull();
  });

  test('a late GET cannot overwrite a local edit made in flight', async () => {
    vi.useFakeTimers();
    const storage = memory(),
      get = deferred<Response>();
    const doFetch = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(() => get.promise)
      .mockImplementation(async (_url, init) => result(JSON.parse(init?.body as string)));
    const sync = new OptionSettingsSync({ storage, fetch: doFetch });
    const reconciling = sync.reconcile();
    await vi.advanceTimersByTimeAsync(0);
    sync.save(doc(22, 'EASY'));
    get.resolve(result(doc(23)));
    await reconciling;
    expect(readStoredOptionSettings(storage)?.settings.gauge).toBe('EASY');
    await sync.flush();
  });

  test('local revisions stay monotonic when the clock moves backwards', async () => {
    vi.useFakeTimers();
    const storage = memory();
    const sync = new OptionSettingsSync({
      storage,
      fetch: async (_url, init) => result(JSON.parse(init?.body as string)),
    });
    sync.save(doc(100));
    sync.save(doc(20, 'EASY'));
    expect(readStoredOptionSettings(storage)).toMatchObject({ updatedAt: 101, settings: { gauge: 'EASY' } });
    await sync.flush();
  });
});

test('local mode saves and resets without enabling or contacting online services', async () => {
  const storage = memory();
  storage.setItem('be-music.local-only', '1');
  const doFetch = vi.fn<typeof fetch>();
  const sync = new OptionSettingsSync({ storage, fetch: doFetch });
  setLibraryOwner(LOCAL_OWNER);
  try {
    await sync.reconcile();
    sync.save(doc());
    await sync.flush();
    expect(readStoredOptionSettings(storage)?.settings.gauge).toBe('HARD');
    await sync.reset();
    expect(storage.getItem('be-music.local-only')).toBe('1');
    expect(doFetch).not.toHaveBeenCalled();
  } finally {
    setLibraryOwner(undefined);
  }
});

test('replays only offline favorite edits after another browser removes a mark', async () => {
  setLibraryOwner('account-a');
  try {
    const storage = memory();
    const initial = { ...doc(10), settings: { favorites: { music: ['m'], charts: ['a'], courses: ['c'] } } };
    const remote = {
      ...doc(100),
      settings: { gauge: 'EASY', favorites: { music: ['m'], charts: ['remote'], courses: ['c'] } },
    };
    const doFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(result(initial))
      .mockRejectedValueOnce(new Error('offline'));
    const first = new OptionSettingsSync({ storage, fetch: doFetch, now: () => 20 });
    await first.reconcile();
    first.save({ ...doc(), settings: { favorites: { music: [], charts: ['a', 'new'], courses: ['c'] } } });
    await first.flush();
    expect(first.favoritesPending).toBe(true);
    doFetch
      .mockResolvedValueOnce(result(remote))
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(result(remote))
      .mockImplementationOnce(async (_url, init) => result(JSON.parse(init?.body as string)));
    const next = new OptionSettingsSync({ storage, fetch: doFetch, now: () => 30 });
    await next.reconcile();
    expect(next.favoritesPending).toBe(false);
    expect(readStoredOptionSettings(storage)?.settings.courseTableURLs).toBeUndefined();
    expect(readStoredOptionSettings(storage)?.settings.bemuseServerURLs).toBeUndefined();
    expect(readStoredOptionSettings(storage)?.settings).toMatchObject({
      gauge: 'EASY',
      favorites: { music: [], charts: ['remote', 'new'], courses: ['c'] },
    });
    expect(new Headers(doFetch.mock.calls.at(-1)?.[1]?.headers).get('be-music-settings-base')).toBe('100');
  } finally {
    setLibraryOwner(undefined);
  }
});

test('retries a first offline favorite when the browser reconnects, over an older version’s reset', async () => {
  setLibraryOwner('account-a');
  try {
    const storage = memory();
    const doFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(result({ version: 0, updatedAt: 10, settings: {}, deleted: true }))
      .mockImplementationOnce(echo);
    const sync = new OptionSettingsSync({ storage, fetch: doFetch, now: () => 30 });
    sync.save({ ...doc(), settings: { gauge: 'HARD', favorites: { music: [], charts: ['new'] } } });
    await sync.flush();
    expect(sync.favoritesPending).toBe(true);
    await sync.retryPendingEdits();
    expect(methodsOf(doFetch)).toEqual(['PUT', 'PUT', 'GET', 'PUT']);
    expect(new Headers(doFetch.mock.calls.at(-1)?.[1]?.headers).get('be-music-settings-base')).toBe('10');
    expect(sync.favoritesPending).toBe(false);
    expect(readStoredOptionSettings(storage)?.settings.favorites).toEqual({ music: [], charts: ['new'] });
  } finally {
    setLibraryOwner(undefined);
  }
});

test.each([15, 100])(
  'replays offline source edits over revision %i without reviving removed URLs',
  async (revision) => {
    setLibraryOwner('account-a');
    try {
      const storage = memory();
      const source = (id: string) => ({ kind: 'catalog' as const, url: 'https://example.com/' + id + '/index.json' });
      const lists = (...ids: string[]) => ({
        externalSources: ids.map(source),
        bemuseServerURLs: ids.map((id) => source(id).url),
        courseTableURLs: ids.map((id) => source(id).url),
      });
      const initial = { ...doc(10), settings: lists('a', 'b') };
      const remote = { ...doc(revision), settings: lists('b', 'remote') };
      const doFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(result(initial))
        .mockRejectedValueOnce(new Error('offline'));
      const first = new OptionSettingsSync({ storage, fetch: doFetch, now: () => 20 });
      await first.reconcile();
      first.save({ ...doc(), settings: lists('a', 'local') });
      await first.flush();
      doFetch
        .mockResolvedValueOnce(result(remote))
        .mockResolvedValueOnce(new Response(null, { status: 409 }))
        .mockResolvedValueOnce(result(remote))
        .mockImplementationOnce(async (_url, init) => result(JSON.parse(init?.body as string)));
      const next = new OptionSettingsSync({ storage, fetch: doFetch, now: () => 30 });
      await next.reconcile();
      expect(readStoredOptionSettings(storage)?.settings).toMatchObject(lists('remote', 'local'));
      expect(new Headers(doFetch.mock.calls.at(-1)?.[1]?.headers).get('be-music-settings-base')).toBe(String(revision));
    } finally {
      setLibraryOwner(undefined);
    }
  },
);

test('retries a table removal once on reconnect and keeps the merged empty list empty', async () => {
  setLibraryOwner('account-a');
  try {
    const storage = memory();
    const [a, b] = FORMER_DEFAULT_COURSE_TABLE_URLS;
    const doFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(result({ ...doc(10), settings: { courseTableURLs: [a, b] } }))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(result({ ...doc(40), settings: { courseTableURLs: [b] } }))
      .mockImplementationOnce(async (_url, init) => result(JSON.parse(init?.body as string)));
    const sync = new OptionSettingsSync({ storage, fetch: doFetch, now: () => 20 });
    await sync.reconcile();
    sync.save({ ...doc(), settings: { courseTableURLs: [a] } });
    await sync.flush();
    expect(readStoredCourseTableURLs(storage)).toEqual([a]);
    await sync.retryPendingEdits();
    expect(readStoredCourseTableURLs(storage)).toEqual([]);
    expect(readStoredOptionSettings(storage)?.settings.removedDefaultCourseTableURLs).toEqual(
      FORMER_DEFAULT_COURSE_TABLE_URLS,
    );
    await sync.retryPendingEdits();
    expect(doFetch).toHaveBeenCalledTimes(5);
  } finally {
    setLibraryOwner(undefined);
  }
});

test.each([
  { conflict: false, withFavorites: false },
  { conflict: true, withFavorites: false },
  { conflict: false, withFavorites: true },
  { conflict: true, withFavorites: true },
])(
  'keeps a removal pending when an earlier add finishes late (conflict $conflict, favorites $withFavorites)',
  async ({ conflict, withFavorites }) => {
    setLibraryOwner('account-a');
    try {
      const storage = memory();
      const started = deferred<void>();
      const release = deferred<void>();
      const library = (...ids: string[]) => ({
        favorites: { music: [], charts: withFavorites ? ids : [] },
        externalSources: ids.map((id) => ({ kind: 'catalog' as const, url: 'https://example.com/' + id })),
      });
      const remote = conflict ? ['remote'] : [];
      const doFetch = vi.fn<typeof fetch>();
      if (conflict)
        doFetch
          .mockResolvedValueOnce(new Response(null, { status: 409 }))
          .mockResolvedValueOnce(result({ ...doc(50), settings: library(...remote) }));
      doFetch
        .mockImplementationOnce(async (_url, init) => {
          started.resolve();
          await release.promise;
          return result(JSON.parse(init?.body as string));
        })
        .mockRejectedValueOnce(new Error('offline'))
        .mockImplementationOnce(async (_url, init) => result(JSON.parse(init?.body as string)));
      const sync = new OptionSettingsSync({ storage, fetch: doFetch, now: () => 20 });
      sync.save({ ...doc(), settings: library('new') });
      const sending = sync.flush();
      await started.promise;
      sync.save({ ...doc(21), settings: library() });
      const removing = sync.flush();
      release.resolve();
      await Promise.all([sending, removing]);
      expect(sync.favoritesPending).toBe(withFavorites);
      expect(readStoredOptionSettings(storage)?.settings).toMatchObject(library(...remote));
      const next = new OptionSettingsSync({ storage, fetch: doFetch });
      await next.retryPendingEdits();
      const retry = doFetch.mock.calls.at(-1)?.[1];
      expect(new Headers(retry?.headers).get('be-music-settings-base')).toBe(conflict ? '51' : '20');
      expect(JSON.parse(retry?.body as string).settings).toMatchObject(library(...remote));
      expect(next.favoritesPending).toBe(false);
      await next.retryPendingEdits();
      expect(doFetch).toHaveBeenCalledTimes(conflict ? 5 : 3);
    } finally {
      setLibraryOwner(undefined);
    }
  },
);

test.each([false, true])('retries a pending reset on reconnect with post-reset settings %s', async (edit) => {
  setLibraryOwner('account-a');
  try {
    const storage = memory();
    const offline = async () => {
      throw new Error('offline');
    };
    await new OptionSettingsSync({ storage, fetch: offline, now: () => 30 }).reset();
    const doFetch = vi.fn<typeof fetch>().mockImplementationOnce(offline).mockImplementation(echo);
    const next = new OptionSettingsSync({ storage, fetch: doFetch });
    if (edit) {
      next.save(doc(31, 'EASY'));
      await next.flush();
    } else await next.reconcile();
    await Promise.all([next.retryPendingEdits(), next.retryPendingEdits()]);
    expect(methodsOf(doFetch)).toEqual(['GET', 'GET', 'PUT']);
    expect(lastSent(doFetch).settings.gauge).toBe(edit ? 'EASY' : undefined);
    expect(readStoredOptionSettings(storage)?.settings.gauge).toBe(edit ? 'EASY' : undefined);
  } finally {
    setLibraryOwner(undefined);
  }
});

test('a late reset acknowledgement cannot publish edits superseded by another tab reset', async () => {
  const storage = memory();
  const reset = (updatedAt: number) => JSON.stringify({ version: 0, updatedAt, settings: {}, deleted: true });
  storage.setItem(RESET_PENDING_KEY, reset(30));
  const doFetch = vi.fn<typeof fetch>(async (url, init) => {
    if (init?.method !== undefined) {
      storage.setItem(OPTION_SETTINGS_STORAGE_KEY, JSON.stringify({ version: 0, updatedAt: 50, settings: {} }));
      storage.setItem(RESET_PENDING_KEY, reset(50));
    }
    return echo(url, init);
  });
  const sync = new OptionSettingsSync({ storage, fetch: doFetch });
  sync.save(doc(40));
  await sync.flush();
  expect(methodsOf(doFetch)).toEqual(['GET', 'PUT']);
  expect(storage.getItem(RESET_PENDING_KEY)).toBe(reset(50));
  expect(readStoredOptionSettings(storage)?.settings).toEqual({});
});

test.each([true, false])('a queued save cannot restore another tab’s reset (offline %s)', async (offline) => {
  const storage = memory();
  const doFetch = vi.fn<typeof fetch>(echo);
  const sync = new OptionSettingsSync({ storage, fetch: doFetch });
  sync.save(doc(20));
  await new OptionSettingsSync({
    storage,
    now: () => 30,
    fetch: async (url, init) => (offline ? new Response(null, { status: 503 }) : echo(url, init)),
  }).reset();
  await sync.retryPendingEdits();
  expect(methodsOf(doFetch)).toEqual(offline ? ['GET', 'PUT'] : ['PUT']);
  expect(lastSent(doFetch).settings).toEqual({});
  expect(readStoredOptionSettings(storage)?.settings).toEqual({});
  expect(storage.getItem(RESET_PENDING_KEY)).toBeNull();
});

test('a save on its way does not bring back what another tab reset', async () => {
  setLibraryOwner('account-a');
  try {
    const storage = memory();
    const read = deferred<Response>();
    const asked = deferred<void>();
    const doFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockImplementationOnce(() => {
        asked.resolve();
        return read.promise;
      });
    const sync = new OptionSettingsSync({ storage, fetch: doFetch });
    sync.save(doc(20));
    const sending = sync.flush();
    await asked.promise;
    await new OptionSettingsSync({ storage, fetch: echo, now: () => 30 }).reset();
    read.resolve(result({ version: 0, updatedAt: 30, settings: {} }));
    await sending;
    expect(methodsOf(doFetch)).toEqual(['PUT', 'GET']);
    expect(readStoredOptionSettings(storage)?.settings).not.toHaveProperty('gauge');
  } finally {
    setLibraryOwner(undefined);
  }
});

test('still sends the in-memory edit when browser storage blocks writes', async () => {
  const storage = memory();
  storage.setItem = () => {
    throw new Error('blocked');
  };
  const doFetch = vi.fn<typeof fetch>(async (_url, init) => result(JSON.parse(init?.body as string)));
  const sync = new OptionSettingsSync({ storage, fetch: doFetch });
  sync.save(doc(20));
  await sync.flush();
  expect(JSON.parse(doFetch.mock.calls[0]![1]!.body as string)).toEqual(doc(20));
});

test('reports offline source changes until retry succeeds and releases subscribers', async () => {
  setLibraryOwner('account-a');
  try {
    const storage = memory();
    const doFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementation(async (_url, init) => result(JSON.parse(init?.body as string)));
    const sync = new OptionSettingsSync({ storage, fetch: doFetch });
    const changed = vi.fn();
    const stop = sync.onSourceSyncChange(changed);
    expect(sync.sourcesPending).toBe(false);
    sync.save({
      ...doc(),
      settings: { externalSources: [{ url: 'https://example.com/catalog.json', kind: 'catalog' }] },
    });
    await sync.flush();
    expect(changed).toHaveBeenLastCalledWith(true);
    expect(new OptionSettingsSync({ storage, fetch: doFetch }).sourcesPending).toBe(true);
    setLibraryOwner('guest');
    expect(sync.sourcesPending).toBe(false);
    setLibraryOwner('account-a');
    await sync.retryPendingEdits();
    expect(changed).toHaveBeenLastCalledWith(false);
    stop();
    sync.save({ ...doc(100), settings: { externalSources: [] } });
    await sync.flush();
    expect(changed).toHaveBeenCalledTimes(2);
  } finally {
    setLibraryOwner(undefined);
  }
});

test('keeps independent folder-only choices across a source sync conflict', async () => {
  setLibraryOwner('account-a');
  try {
    const storage = memory();
    const a = 'https://a.example.com/index.json',
      b = 'https://b.example.com/index.json';
    const source = (revision: number, urls: string[]) => ({
      ...doc(revision),
      settings: { bemuseServerURLs: [a, b], folderOnlySourceURLs: urls },
    });
    const doFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(result(source(1, [])))
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(result(source(30, [b])))
      .mockImplementationOnce(async (_url, init) => result(JSON.parse(init?.body as string)));
    const sync = new OptionSettingsSync({ storage, fetch: doFetch });
    await sync.reconcile();
    sync.save(source(20, [a]));
    expect(sync.sourcesPending).toBe(true);
    await sync.flush();
    expect(sync.folderOnlySourceURLs).toEqual([b, a]);
    expect(sync.sourcesPending).toBe(false);
    setLibraryOwner('guest');
    expect(sync.folderOnlySourceURLs).toEqual([]);
  } finally {
    setLibraryOwner(undefined);
  }
});
