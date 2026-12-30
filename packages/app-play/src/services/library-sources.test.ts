import { OptionSettingsSync } from '../option-settings-sync.ts';
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { bemuseServerList, readStoredBemuseServerURLs, BEMUSE_SERVER_URLS_STORAGE_KEY } from '../bemuse-server.ts';
import {
  readStoredCourseTableURLs,
  courseTableList,
  COURSE_TABLE_URLS_STORAGE_KEY,
  DEFAULT_COURSE_TABLE_URLS,
} from '../course-table-import.ts';
import { OPTION_SETTINGS_STORAGE_KEY, readStoredOptionSettings, writeOptionSettings } from '../option-settings.ts';
import { clearPlayerSettings } from '../player-storage.ts';
import { EXTERNAL_SOURCES_STORAGE_KEY, externalSourceList, readStoredExternalSources } from './external-sources.ts';
import { libraryKey, setLibraryOwner, UNVERIFIED_OWNER } from './library-owner.ts';

// Without Web Locks a change is stored at once: these tests follow what one tab reads of another, not whose turn it is.
beforeEach(() => vi.stubGlobal('navigator', {}));
afterEach(() => void vi.unstubAllGlobals());

function memory() {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    key: (i: number) => [...values.keys()][i] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}
const settings = {
  externalSources: [{ url: 'https://songs.example.com/catalog.json', kind: 'catalog' as const }],
  bemuseServerURLs: ['https://songs.example.com/index.json'],
  courseTableURLs: ['https://songs.example.com/table.json'],
};
const doc = { version: 0 as const, updatedAt: 17, settings };
function read(storage: ReturnType<typeof memory>) {
  return {
    externalSources: readStoredExternalSources(storage),
    bemuseServerURLs: readStoredBemuseServerURLs(storage),
    courseTableURLs: readStoredCourseTableURLs(storage),
  };
}
afterEach(() => setLibraryOwner(undefined));

test('switching profiles and resetting a guest cannot expose or remove other subscriptions', () => {
  const storage = memory();
  setLibraryOwner('account-a');
  writeOptionSettings(doc, storage);
  expect(read(storage)).toEqual(settings);
  for (const owner of ['account-b', 'guest', UNVERIFIED_OWNER]) {
    setLibraryOwner(owner);
    expect(JSON.stringify(read(storage))).not.toContain('songs.example.com');
  }
  setLibraryOwner('guest');
  externalSourceList.change(() => [], storage);
  bemuseServerList.change(() => [], storage);
  courseTableList.change(() => [], storage);
  expect(read(storage)).toEqual({ externalSources: [], bemuseServerURLs: [], courseTableURLs: [] });
  clearPlayerSettings(storage);
  setLibraryOwner('account-a');
  expect(read(storage)).toEqual(settings);
});

test('uses the matching older settings document instead of the last shared source lists', () => {
  const storage = memory();
  setLibraryOwner('account-a');
  storage.setItem(libraryKey(OPTION_SETTINGS_STORAGE_KEY), JSON.stringify(doc));
  setLibraryOwner('account-b');
  const empty = { externalSources: [], bemuseServerURLs: [], courseTableURLs: [] };
  storage.setItem(libraryKey(OPTION_SETTINGS_STORAGE_KEY), JSON.stringify({ ...doc, settings: empty }));
  storage.setItem(EXTERNAL_SOURCES_STORAGE_KEY, JSON.stringify(settings.externalSources));
  storage.setItem(BEMUSE_SERVER_URLS_STORAGE_KEY, JSON.stringify(settings.bemuseServerURLs));
  storage.setItem(COURSE_TABLE_URLS_STORAGE_KEY, JSON.stringify(settings.courseTableURLs));
  expect(readStoredExternalSources(storage)).toEqual([]);
  setLibraryOwner('guest');
  expect(JSON.stringify(read(storage))).not.toContain('songs.example.com');
  setLibraryOwner('account-a');
  expect(read(storage)).toEqual(settings);
});

test('retains original device lists on an upgrade before any profile has saved settings', () => {
  const storage = memory();
  externalSourceList.change(() => settings.externalSources, storage);
  bemuseServerList.change(() => settings.bemuseServerURLs, storage);
  courseTableList.change(() => settings.courseTableURLs, storage);
  setLibraryOwner('account-a');
  expect(read(storage)).toEqual(settings);
  writeOptionSettings({ ...doc, updatedAt: 10 }, storage);
  expect(read(storage)).toEqual(settings);
});

test('only migrates a device settings document before the first profile saves settings', () => {
  const storage = memory();
  storage.setItem(OPTION_SETTINGS_STORAGE_KEY, JSON.stringify(doc));
  setLibraryOwner('account-a');
  expect(read(storage)).toEqual(settings);
  expect(readStoredOptionSettings(storage)?.settings).toMatchObject(settings);
  storage.setItem(libraryKey(OPTION_SETTINGS_STORAGE_KEY), JSON.stringify(doc));
  storage.setItem(EXTERNAL_SOURCES_STORAGE_KEY, JSON.stringify(settings.externalSources));
  setLibraryOwner('guest');
  expect(readStoredOptionSettings(storage)?.settings).toEqual({});
  expect(storage.getItem(OPTION_SETTINGS_STORAGE_KEY)).toBe(JSON.stringify(doc));
});

test('a broken profile document never falls back to shared URLs', () => {
  const storage = memory();
  storage.setItem(EXTERNAL_SOURCES_STORAGE_KEY, JSON.stringify(settings.externalSources));
  setLibraryOwner('account-a');
  storage.setItem(libraryKey(OPTION_SETTINGS_STORAGE_KEY), '{');
  expect(readStoredExternalSources(storage)).toEqual([]);
  expect(readStoredOptionSettings(storage)).toBeUndefined();
});

test('a newer list from an older client restores tables previously removed on this device', async () => {
  const storage = memory();
  setLibraryOwner('account-a');
  courseTableList.change(() => [], storage);
  writeOptionSettings(
    {
      ...doc,
      updatedAt: 10,
      settings: { courseTableURLs: [], removedDefaultCourseTableURLs: [...DEFAULT_COURSE_TABLE_URLS] },
    },
    storage,
  );
  expect(readStoredCourseTableURLs(storage)).toEqual([]);
  const restored = DEFAULT_COURSE_TABLE_URLS.slice(0, 1);
  const sync = new OptionSettingsSync({
    storage,
    fetch: async () => Response.json({ ...doc, settings: { courseTableURLs: restored } }),
  });
  await sync.reconcile();
  expect(readStoredOptionSettings(storage)?.settings.courseTableURLs).toEqual(restored);
  expect(readStoredCourseTableURLs(storage)).toEqual(restored);
});

test('only a replacement list supersedes the saved removal of all default tables', () => {
  const storage = memory();
  setLibraryOwner('account-a');
  writeOptionSettings(
    { ...doc, settings: { courseTableURLs: [], removedDefaultCourseTableURLs: [...DEFAULT_COURSE_TABLE_URLS] } },
    storage,
  );
  expect(readStoredCourseTableURLs(storage)).toEqual([]);
  writeOptionSettings({ ...doc, settings: { externalSources: [] } }, storage);
  expect(readStoredCourseTableURLs(storage)).toEqual([]);
  writeOptionSettings({ ...doc, settings: { courseTableURLs: [] } }, storage);
  expect(readStoredCourseTableURLs(storage)).toEqual(DEFAULT_COURSE_TABLE_URLS);
});
