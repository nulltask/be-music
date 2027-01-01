import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { DEFAULT_BEMUSE_SERVER_URLS, FORMER_DEFAULT_BEMUSE_SERVER_URLS } from '../bemuse-server.ts';
import { FORMER_DEFAULT_COURSE_TABLE_URLS } from '../course-table-import.ts';
import type { OptionSettingsDocument, RawOptionSettings } from '../option-settings.ts';
import { OptionSettingsSync } from '../option-settings-sync.ts';
import type { PlayerStorage } from '../player-storage.ts';
import { registryOrigin } from '../service-links.ts';
import { setLibraryOwner } from './library-owner.ts';
import { LINKED_GUESTS_PATH, takeOverLinkedGuests } from './linked-guests.ts';

// Without Web Locks a change is stored at once.
beforeEach(() => vi.stubGlobal('navigator', {}));
afterEach(() => {
  setLibraryOwner(undefined);
  vi.unstubAllGlobals();
});

const of = (owner: string, name: string) => `be-music.owner:${owner}:${name}`;
const guests = (name: string) => of('account-g', name);
const account = (name: string) => of('account-a', name);
const document = (settings: RawOptionSettings, updatedAt = 5): OptionSettingsDocument => ({
  version: 0,
  updatedAt,
  settings,
});
const uuid = (n: number) => `12345678-1234-1234-1234-${String(n).padStart(12, '0')}`;
const row = (n: number) => `registry:${registryOrigin('localhost')}:${uuid(n)}:${uuid(n)}`;

function memory(entries: Record<string, unknown>): PlayerStorage & { values: Map<string, string> } {
  const values = new Map(
    Object.entries(entries).map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)]),
  );
  return {
    values,
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  };
}

/** The account's page, with the server's copies of the account and of the guests by subject. */
function page(
  entries: Record<string, unknown>,
  server: {
    settings?: OptionSettingsDocument;
    /** What Accounts answers the Worker. */
    linked?: readonly string[];
    guests?: Record<string, unknown>;
    offline?: boolean;
  } = {},
) {
  const storage = memory(entries);
  const copies = new Map(Object.entries(server.guests ?? {}));
  const deleted: string[] = [];
  const doFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    if (server.offline) throw new TypeError('offline');
    const url = input as string;
    expect(new Headers(init?.headers).get('be-music-library-owner')).toBe('account-a');
    if (url === LINKED_GUESTS_PATH)
      return Response.json({ guests: server.linked ?? ['g'], copies: [...copies.keys()] });
    if (url.startsWith(`${LINKED_GUESTS_PATH}/`)) {
      const guest = url.slice(LINKED_GUESTS_PATH.length + 1);
      if (init?.method === 'DELETE') {
        deleted.push(guest);
        copies.delete(guest);
        return new Response(null, { status: 204 });
      }
      return copies.has(guest) ? Response.json(copies.get(guest)) : new Response(null, { status: 204 });
    }
    if (init?.method === 'PUT') {
      beforeWrite();
      const base = new Headers(init.headers).get('be-music-settings-base');
      if (server.settings && base !== String(server.settings.updatedAt)) return new Response(null, { status: 409 });
      server.settings = JSON.parse(init.body as string) as OptionSettingsDocument;
    }
    return server.settings ? Response.json(server.settings) : new Response(null, { status: 204 });
  });
  /** Runs as a document of the account reaches the server. */
  const beforeWrite = vi.fn(() => undefined as void);
  const movePlays = vi.fn(async () => undefined);
  const recent = vi.fn(async () => undefined);
  const syncMembership = vi.fn(async () => !server.offline);
  const warn = vi.fn();
  return {
    storage,
    server,
    fetch: doFetch,
    deleted,
    beforeWrite,
    movePlays,
    recent,
    syncMembership,
    warn,
    copies,
    json: (key: string): unknown => JSON.parse(storage.values.get(key) ?? 'null'),
    left: () => [...storage.values.keys()].filter((key) => key.startsWith(guests(''))),
    async visit() {
      setLibraryOwner('account-a');
      const settings = new OptionSettingsSync({ storage, fetch: doFetch, now: () => 100 });
      await settings.reconcile();
      await takeOverLinkedGuests({
        storage,
        fetch: doFetch,
        settings,
        movePlays,
        databases: { 'be-music-recent-plays': recent },
        syncMembership,
        warn,
      });
    },
  };
}

describe('a guest merged into the account', () => {
  test('gives it their favourites and lists, and the account keeps its options', async () => {
    const visited = page(
      {
        [guests('be-music.option-settings')]: document({
          gauge: 'EASY',
          courseTableURLs: [...FORMER_DEFAULT_COURSE_TABLE_URLS, 'https://table.example/guest'],
          bemuseServerURLs: [
            ...DEFAULT_BEMUSE_SERVER_URLS,
            ...FORMER_DEFAULT_BEMUSE_SERVER_URLS,
            'https://songs.example.com/index.json',
          ],
        }),
        [guests('be-music.favorites')]: { music: [], charts: ['both', 'guest'] },
        [guests('be-music.settings-acknowledged')]: document({}),
      },
      {
        settings: document({
          gauge: 'HARD',
          courseTableURLs: [],
          removedDefaultCourseTableURLs: [...FORMER_DEFAULT_COURSE_TABLE_URLS],
          bemuseServerURLs: [],
          favorites: { music: ['mine'], charts: ['own', 'both'] },
        }),
      },
    );
    await visited.visit();
    expect(visited.warn).not.toHaveBeenCalled();
    expect(visited.server.settings?.settings).toMatchObject({
      gauge: 'HARD',
      favorites: { music: ['mine'], charts: ['own', 'both', 'guest'] },
      // The account lacks the tables and servers that players start with, or did in earlier versions.
      bemuseServerURLs: ['https://songs.example.com/index.json'],
      courseTableURLs: ['https://table.example/guest'],
      removedDefaultCourseTableURLs: [...FORMER_DEFAULT_COURSE_TABLE_URLS],
    });
    expect(visited.json(account('be-music.favorites'))).toMatchObject({ charts: ['own', 'both', 'guest'] });
    expect(visited.left()).toEqual([]);
    expect(visited.movePlays).toHaveBeenCalledWith('account-g', 'account-a');
    expect(visited.recent).toHaveBeenCalledWith('account-g');
  });

  test('gives their options to an account without any', async () => {
    const visited = page({ [guests('be-music.option-settings')]: document({ gauge: 'EASY' }) });
    await visited.visit();
    expect(visited.server.settings?.settings.gauge).toBe('EASY');
    expect(visited.left()).toEqual([]);
  });

  test('leaves the options another device stored for the account at that moment', async () => {
    const visited = page({
      [guests('be-music.option-settings')]: document({ gauge: 'EASY', favorites: { music: [], charts: ['guest'] } }),
    });
    visited.beforeWrite.mockImplementationOnce(() => {
      visited.server.settings = document({ gauge: 'HARD', favorites: { music: [], charts: ['own'] } }, 50);
    });
    await visited.visit();
    expect(visited.server.settings?.settings).toMatchObject({
      gauge: 'HARD',
      favorites: { charts: ['own', 'guest'] },
    });
  });

  test('adds what they collected beside the account’s own, which wins where both have one', async () => {
    const visited = page({
      [guests('be-music.table-chart-picks')]: { both: 'guest', guest: 'guest' },
      [account('be-music.table-chart-picks')]: { both: 'account' },
      [guests('be-music.withdrawn-registry-charts')]: { [row(1)]: 'not-found' },
      [guests('be-music.discovery:https://r.example')]: { enabled: false, range: 'week', hidden: ['1', '2'] },
      [account('be-music.discovery:https://r.example')]: { enabled: true, range: 'month', hidden: ['2', '3'] },
      [guests('be-music.library-membership')]: { folders: [], excluded: [row(1)], revision: 4 },
      [guests('be-music.select-position')]: 'guest',
      [account('be-music.select-position')]: 'account',
      [guests('be-music.source-added:abc')]: '1',
    });
    await visited.visit();
    expect(visited.warn).not.toHaveBeenCalled();
    expect(visited.json(account('be-music.table-chart-picks'))).toEqual({ both: 'account', guest: 'guest' });
    expect(visited.json(account('be-music.withdrawn-registry-charts'))).toEqual({ [row(1)]: 'not-found' });
    expect(visited.json(account('be-music.discovery:https://r.example'))).toEqual({
      enabled: true,
      range: 'month',
      hidden: ['2', '3', '1'],
    });
    expect(visited.json(account('be-music.library-membership'))).toMatchObject({ excluded: [row(1)], dirty: true });
    expect(visited.storage.values.get(account('be-music.select-position'))).toBe('account');
    expect(visited.storage.values.get(account('be-music.source-added:abc'))).toBe('1');
    expect(visited.left()).toEqual([]);
  });

  test('is found on the server when they played on another device, and deleted there last', async () => {
    const visited = page(
      {},
      {
        settings: document({ gauge: 'HARD' }),
        guests: {
          g: {
            settings: document({ gauge: 'EASY', favorites: { music: [], charts: ['guest'] } }),
            membership: { folders: [], excluded: [row(1)], revision: 1 },
          },
        },
      },
    );
    visited.syncMembership.mockResolvedValueOnce(false);
    await visited.visit();
    // The account's library choices are not on the server yet.
    expect(visited.deleted).toEqual([]);
    await visited.visit();
    expect(visited.deleted).toEqual(['g']);
    expect(visited.server.settings?.settings).toMatchObject({ gauge: 'HARD', favorites: { charts: ['guest'] } });
    expect(visited.json(account('be-music.library-membership'))).toMatchObject({ excluded: [row(1)] });
  });

  test('costs one request a visit once they left nothing, however many there are', async () => {
    const linked = Array.from({ length: 40 }, (_, n) => `g${n}`);
    const kept = { settings: document({ favorites: { music: [], charts: ['guest'] } }) };
    const visited = page({}, { settings: document({}), linked, guests: { g7: kept } });
    const asked = () =>
      visited.fetch.mock.calls.flatMap(([url]) =>
        typeof url === 'string' && url.startsWith(LINKED_GUESTS_PATH) ? [url] : [],
      );
    await visited.visit();
    expect(asked()).toEqual(['', '/g7', '/g7'].map((path) => LINKED_GUESTS_PATH + path));
    expect(visited.deleted).toEqual(['g7']);
    visited.fetch.mockClear();
    await visited.visit();
    expect(asked()).toEqual([LINKED_GUESTS_PATH]);
    // What another tab stored for one of them still moves.
    visited.storage.values.set(of('account-g9', 'be-music.table-chart-picks'), JSON.stringify({ late: 'guest' }));
    await visited.visit();
    expect(visited.json(account('be-music.table-chart-picks'))).toEqual({ late: 'guest' });
  });

  test('changes nothing when there is nothing left', async () => {
    const visited = page({ [guests('be-music.favorites')]: { music: [], charts: ['guest'] } });
    await visited.visit();
    const before = new Map(visited.storage.values);
    const { settings } = visited.server;
    await visited.visit();
    expect(visited.storage.values).toEqual(before);
    expect(visited.server.settings).toEqual(settings);
  });

  test('waits while the account’s settings are unknown', async () => {
    const entries = {
      [guests('be-music.option-settings')]: document({ gauge: 'EASY' }),
      [guests('be-music.table-chart-picks')]: { guest: 'guest' },
    };
    const visited = page(entries, { offline: true });
    await visited.visit();
    expect(Object.fromEntries(visited.storage.values)).toEqual(Object.fromEntries(memory(entries).values));
    visited.server.offline = false;
    await visited.visit();
    expect(visited.server.settings?.settings.gauge).toBe('EASY');
    expect(visited.left()).toEqual([]);
  });

  test('keeps their copy where storage is full, or a newer player wrote it', async () => {
    const visited = page({
      [guests('be-music.table-chart-picks')]: { guest: 'guest' },
      [guests('be-music.favorites')]: { music: [], charts: ['guest'] },
    });
    visited.storage.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    await visited.visit();
    expect(visited.left()).toHaveLength(2);

    const newer = page({ [guests('be-music.option-settings')]: { version: 99, updatedAt: 5, settings: {} } });
    await newer.visit();
    expect(newer.left()).toEqual([guests('be-music.option-settings')]);
  });

  test('moves the rest when one part fails', async () => {
    const visited = page({ [guests('be-music.favorites')]: { music: [], charts: ['guest'] } });
    visited.movePlays.mockRejectedValueOnce(new Error('blocked'));
    await visited.visit();
    expect(visited.warn).toHaveBeenCalledTimes(1);
    expect(visited.left()).toEqual([]);
  });
});

test.each([
  ['a guest Accounts does not name', 'account-a', []],
  ['another guest than Accounts names', 'account-a', ['other']],
  ['an answer that names no guests', 'account-a', undefined],
  ['a browser that is signed out', 'guest', ['g']],
  ['an offline page', 'unverified', ['g']],
])('leaves what is stored alone for %s', async (_what, owner, linked) => {
  const entries = {
    [guests('be-music.favorites')]: { music: [], charts: ['guest'] },
    [of('guest', 'be-music.favorites')]: { music: [], charts: ['signed-out'] },
  };
  const storage = memory(entries);
  const movePlays = vi.fn(async (_from: string, _to: string) => undefined);
  setLibraryOwner(owner);
  await takeOverLinkedGuests({
    storage,
    fetch: async (input) =>
      input === LINKED_GUESTS_PATH
        ? Response.json({ guests: linked, copies: linked })
        : new Response(null, { status: 204 }),
    settings: new OptionSettingsSync({ storage, fetch: async () => new Response(null, { status: 204 }) }),
    movePlays,
    databases: { 'be-music-recent-plays': async () => undefined },
    syncMembership: async () => true,
  });
  expect(Object.fromEntries(storage.values)).toEqual(Object.fromEntries(memory(entries).values));
  expect(movePlays.mock.calls.filter(([from]) => from !== 'account-other')).toEqual([]);
});
