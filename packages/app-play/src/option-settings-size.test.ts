// Documents larger than a browser takes with `keepalive` (64 KiB), which some 600 favourites reach, and larger than the
// server takes.
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { OptionSettingsSync } from './option-settings-sync.ts';
import { readStoredOptionSettings, type OptionSettingsDocument } from './option-settings.ts';
import { setLibraryOwner } from './services/library-owner.ts';

const KEEPALIVE_LIMIT = 64 * 1024;

function memory(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
    key: (index) => [...values.keys()][index] ?? null,
  };
}

/** Favourites as the rows of Registry charts are named, 115 bytes each with their quotes and comma. */
function favorites(count: number) {
  const charts = Array.from({ length: count }, (_, index) => {
    const id = `12345678-1234-1234-1234-${String(index).padStart(12, '0')}`;
    return `registry:https://registry.be-music.app:${id}:${id}`;
  });
  return { music: [], charts };
}

const marked = (count: number, updatedAt = 10): OptionSettingsDocument => ({
  version: 0,
  updatedAt,
  settings: { gauge: 'HARD', favorites: favorites(count) },
});

/** A server that takes documents up to `maxBytes`, reached through a browser's `fetch`. */
function serverTaking(maxBytes: number) {
  const server = { stored: undefined as OptionSettingsDocument | undefined, maxBytes, keptAlive: [] as boolean[] };
  const doFetch = async (_url: unknown, init?: RequestInit): Promise<Response> => {
    if (init?.method === undefined)
      return server.stored ? Response.json(server.stored) : new Response(null, { status: 204 });
    const body = init.body as string;
    const bytes = new TextEncoder().encode(body).byteLength;
    if (init.keepalive && bytes > KEEPALIVE_LIMIT) throw new TypeError('Failed to fetch');
    server.keptAlive.push(init.keepalive === true);
    if (bytes > server.maxBytes) return Response.json({ error: 'too-large' }, { status: 413 });
    server.stored = JSON.parse(body);
    return Response.json(server.stored);
  };
  return { server, doFetch: doFetch as typeof fetch };
}

afterEach(() => {
  setLibraryOwner(undefined);
  vi.useRealTimers();
});

describe.each(['account-a', 'guest'])('favourites of %s', (owner) => {
  test.each([500, 600, 5000])('reach the server, %i of them', async (count) => {
    setLibraryOwner(owner);
    const { server, doFetch } = serverTaking(1024 * 1024);
    const sync = new OptionSettingsSync({ storage: memory(), fetch: doFetch, now: () => 10 });
    sync.save(marked(count));
    await sync.flush();
    expect(server.stored?.settings).toEqual({ gauge: 'HARD', favorites: favorites(count) });
    // A small document outlives the page that sent it, which a large one cannot.
    expect(server.keptAlive).toEqual([count === 500]);
    expect(sync.tooLarge).toBe(false);
  });
});

test('the next visit sends a large document whose request the closing page took with it', async () => {
  setLibraryOwner('account-a');
  const storage = memory();
  const closed: typeof fetch = async () => {
    throw new DOMException('The user aborted a request.', 'AbortError');
  };
  const last = new OptionSettingsSync({ storage, fetch: closed, now: () => 10 });
  last.save(marked(5000));
  await last.flush();
  const { server, doFetch } = serverTaking(1024 * 1024);
  await new OptionSettingsSync({ storage, fetch: doFetch, now: () => 20 }).reconcile();
  expect(server.stored?.settings).toMatchObject({ favorites: favorites(5000) });
});

test('says so while the server refuses the document for its size, and stops once it takes one', async () => {
  setLibraryOwner('account-a');
  const storage = memory();
  const { server, doFetch } = serverTaking(100 * 1024);
  const sync = new OptionSettingsSync({ storage, fetch: doFetch, now: () => 10 });
  const seen: boolean[] = [];
  sync.onSourceSyncChange(() => seen.push(sync.tooLarge));
  sync.save(marked(1000));
  await sync.flush();
  expect(sync.tooLarge).toBe(true);
  expect(server.stored).toBeUndefined();
  // This browser keeps them.
  expect(readStoredOptionSettings(storage)?.settings.favorites).toEqual(favorites(1000));

  // A page that opens later learns it as it sends them again.
  const next = new OptionSettingsSync({ storage, fetch: doFetch, now: () => 20 });
  await next.reconcile();
  expect(next.tooLarge).toBe(true);

  sync.save(marked(800, 30));
  await sync.flush();
  expect(sync.tooLarge).toBe(false);
  expect(server.stored?.settings).toMatchObject({ favorites: favorites(800) });
  expect(seen).toEqual([true, false]);
});

test('a request that did not get through does not count as a refusal', async () => {
  setLibraryOwner('account-a');
  const sync = new OptionSettingsSync({
    storage: memory(),
    fetch: async () => Response.json({ error: 'unavailable' }, { status: 503 }),
    now: () => 10,
  });
  sync.save(marked(1));
  await sync.flush();
  expect(sync.tooLarge).toBe(false);
});

test('a page starts without waiting for a large document to get through a slow connection', async () => {
  vi.useFakeTimers();
  setLibraryOwner('account-a');
  const storage = memory();
  const offline: typeof fetch = async () => {
    throw new TypeError('offline');
  };
  new OptionSettingsSync({ storage, fetch: offline, now: () => 10 }).save(marked(5000));
  const { server, doFetch } = serverTaking(1024 * 1024);
  const slow = (async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') await new Promise((resolve) => setTimeout(resolve, 15_000));
    return doFetch(url, init);
  }) as typeof fetch;
  const sync = new OptionSettingsSync({ storage, fetch: slow, now: () => 20 });
  let started = false;
  void sync.reconcile().then(() => (started = true));
  await vi.advanceTimersByTimeAsync(9_000);
  expect(started).toBe(false);
  await vi.advanceTimersByTimeAsync(2_000);
  expect(started).toBe(true);
  expect(server.stored).toBeUndefined();
  await vi.advanceTimersByTimeAsync(5_000);
  await sync.flush();
  expect(server.stored?.settings).toMatchObject({ favorites: favorites(5000) });
});
