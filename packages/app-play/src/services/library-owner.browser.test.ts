import { fetchSubscriptions } from './registry-library.ts';
import { readStoredFavorites, storedFavorites } from './favorites-storage.ts';
import { flushSharedStores } from '../shared-store.ts';
import { readStoredOptionSettings, resetStoredOptions, writeOptionSettings } from '../option-settings.ts';
import { expect, test } from 'vite-plus/test';
import {
  currentLibraryOwner,
  libraryOwner,
  readLibraryOwner,
  databaseName,
  setLibraryOwner,
  UNVERIFIED_OWNER,
} from './library-owner.ts';
import { indexedDBRecentPlayStore as charts } from './recent-plays.ts';
import { indexedDBRecentCourseStore as courses } from './recent-courses.ts';
test('switching profiles and resetting the guest leaves another player’s marks in place', () => {
  const original = currentLibraryOwner();
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
    get length() {
      return values.size;
    },
    key: (i: number) => [...values.keys()][i] ?? null,
  };
  try {
    const favorites = { music: [], charts: ['mine'] };
    setLibraryOwner('account-a');
    storedFavorites.change(() => favorites, storage);
    flushSharedStores();
    writeOptionSettings({ version: 0, updatedAt: 1, settings: { favorites } }, storage);
    setLibraryOwner('guest');
    expect(readStoredFavorites(storage).charts).toEqual([]);
    expect(readStoredOptionSettings(storage)).toBeUndefined();
    resetStoredOptions(20, storage);
    setLibraryOwner('account-a');
    expect(readStoredFavorites(storage)).toEqual(favorites);
    expect(readStoredOptionSettings(storage)?.settings.favorites).toEqual(favorites);
  } finally {
    setLibraryOwner(original);
  }
});

test('a failed session check never selects guest storage', async () => {
  expect(await readLibraryOwner(async () => new Response('null'))).toEqual({ owner: 'guest', hasLinkedGuests: false });
  expect(await readLibraryOwner(async () => new Response('null', { status: 503 }))).toBeUndefined();
  expect(await readLibraryOwner(async () => new Response('{}'))).toBeUndefined();
  expect(await readLibraryOwner(async () => Response.json({ user: { id: 'a/b' } }))).toEqual({
    owner: 'account-a%2Fb',
    hasLinkedGuests: false,
  });
  expect(await readLibraryOwner(async () => Response.json({ user: { id: 'a', linkedGuestCount: 2 } }))).toEqual({
    owner: 'account-a',
    hasLinkedGuests: true,
  });
});

test('chart and course history stay with the verified account across visits', async () => {
  const original = currentLibraryOwner();
  const account = libraryOwner({ user: { id: crypto.randomUUID() } });
  setLibraryOwner(account);
  const name = databaseName('be-music-recent-plays')!;
  expect(name).not.toBe('be-music-recent-plays');
  try {
    await charts.save({ id: 'first', title: 'First', playedAt: 1 }, []);
    await courses.save(
      {
        playedAt: 1,
        definition: {
          name: 'Test',
          kind: 'grade',
          stages: [{ sha256: 'a'.repeat(64) }],
          constraints: [],
          trophies: [],
          release: true,
          source: { format: 'beatoraja-json' },
        },
      },
      [],
    );
    for (const other of [libraryOwner(null), libraryOwner({ user: { id: crypto.randomUUID() } }), UNVERIFIED_OWNER]) {
      setLibraryOwner(other);
      expect(await charts.readAll()).toEqual([]);
      expect(await courses.readAll()).toEqual([]);
    }
    setLibraryOwner(account);
    expect(await charts.readAll()).toMatchObject([{ id: 'first' }]);
    expect(await courses.readAll()).toMatchObject([{ definition: { name: 'Test' } }]);
  } finally {
    setLibraryOwner(original);
    indexedDB.deleteDatabase(name);
  }
});

test('binds subscription queries to the verified page owner and skips them when offline', async () => {
  const previous = currentLibraryOwner();
  const sent: (string | null)[] = [];
  const fetch = async (_: string, init?: RequestInit) => {
    sent.push(new Headers(init?.headers).get('be-music-library-owner'));
    return Response.json({ items: [] });
  };
  try {
    setLibraryOwner('account-a');
    await fetchSubscriptions(fetch);
    setLibraryOwner(UNVERIFIED_OWNER);
    expect(await fetchSubscriptions(fetch)).toEqual({ ok: false, failure: 'unavailable' });
    expect(sent).toEqual(['account-a']);
  } finally {
    setLibraryOwner(previous);
  }
});
