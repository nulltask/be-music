import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, test } from 'vite-plus/test';
import { storageKey, setLibraryOwner } from './library-owner.ts';
import {
  describeDatabase,
  describeLocalStorageKey,
  formatBytes,
  formatKey,
  listLocalStorage,
  readIndexedDB,
  sortDatabases,
  utf8Bytes,
  viewLocalStorageValue,
  viewStoredValue,
} from './local-data.ts';

function storage(entries: Record<string, string>): Pick<Storage, 'length' | 'key' | 'getItem'> {
  const keys = Object.keys(entries);
  return { length: keys.length, key: (index) => keys[index] ?? null, getItem: (key) => entries[key] ?? null };
}

afterEach(() => setLibraryOwner(undefined));

describe('local data viewer', () => {
  test('formats byte counts in powers of 1024', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1023)).toBe('1023 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(12 * 1024 * 1024)).toBe('12.0 MB');
    expect(formatBytes(3 * 1024 ** 3)).toBe('3.0 GB');
  });

  test('counts UTF-8 bytes', () => {
    expect(utf8Bytes('abc')).toBe(3);
    expect(utf8Bytes('»')).toBe(2);
    expect(utf8Bytes('譜面')).toBe(6);
  });

  test("lists localStorage with the player's own keys first, each group by key, with what they hold", () => {
    const entries = listLocalStorage(
      storage({
        'other.key': 'x',
        'be-music.hi-speed': '2.5',
        'be-music.option-settings': '{"a":1}',
        'be-music.unknown': '',
      }),
    );
    expect(entries.map((entry) => entry.key)).toEqual([
      'be-music.hi-speed',
      'be-music.option-settings',
      'be-music.unknown',
      'other.key',
    ]);
    expect(entries[1]).toEqual({
      key: 'be-music.option-settings',
      value: '{"a":1}',
      bytes: 24 + 7,
      description: 'Every Options dialog setting',
    });
    expect(entries[2]).not.toHaveProperty('description');
    expect(describeLocalStorageKey('be-music.chart-best-records')).toBe(
      'Best records of each chart, per judge ruleset',
    );
  });

  test("says what the current owner's keys hold, and leaves other owners' keys out", () => {
    setLibraryOwner('guest');
    const own = storageKey('be-music.option-settings');
    const unknown = 'be-music.owner:guest:be-music.unknown';
    const entries = listLocalStorage(
      storage({
        [own]: '{"a":1}',
        [unknown]: '',
        'be-music.owner:account-alice:be-music.option-settings': '{"a":2}',
        'be-music.hi-speed': '2.5',
      }),
    );
    expect(entries.map(({ key, description }) => [key, description])).toEqual([
      ['be-music.hi-speed', 'Initial hi-speed for the next play'],
      [own, 'Every Options dialog setting'],
      [unknown, undefined],
    ]);
  });

  test('shows a localStorage value as pretty JSON when it is an object, else as text', () => {
    expect(viewLocalStorageValue('{"a":[1,2]}')).toEqual({
      kind: 'json',
      bytes: 11,
      text: '{\n  "a": [\n    1,\n    2\n  ]\n}',
    });
    expect(viewLocalStorageValue('2.5')).toEqual({ kind: 'text', bytes: 3, text: '2.5' });
    expect(viewLocalStorageValue('not json')).toEqual({ kind: 'text', bytes: 8, text: 'not json' });
  });

  test('describes blobs and binary data instead of reading them', () => {
    expect(viewStoredValue(new Blob(['x'.repeat(2048)], { type: 'application/gzip' }))).toEqual({
      kind: 'blob',
      bytes: 2048,
      text: 'Blob, 2.0 KB, application/gzip',
    });
    expect(viewStoredValue(new Uint8Array(10))).toEqual({ kind: 'binary', bytes: 10, text: 'Binary data, 10 B' });
    expect(viewStoredValue({ version: 1 })).toEqual({ kind: 'json', bytes: 13, text: '{\n  "version": 1\n}' });
    expect(viewStoredValue('text')).toEqual({ kind: 'text', bytes: 4, text: 'text' });
  });

  test("names the player's databases and stores, and lists them first", () => {
    expect(describeDatabase('be-music-replays')).toBe('Replay history and slots');
    expect(describeDatabase('be-music-replays', 'replaySlotData')).toBe('Replay files, gzip-compressed');
    expect(describeDatabase('be-music-charts', 'parsedCharts')).toBe(
      'Each chart’s parse result, by the SHA-256 of its file',
    );
    expect(describeDatabase('be-music-folders', 'folders')).toBe('The remembered folders');
    expect(describeDatabase('be-music-registry-courses')).toBe('Courses you added from the Be-Music Registry');
    expect(describeDatabase('be-music-folder-snapshots')).toBe('Cached folder contents for faster chart listings');
    expect(describeDatabase('be-music-folder-snapshots', 'snapshots')).toBe(
      'Each folder’s file listing, and the size, modification time and parse key of its chart files',
    );
    expect(describeDatabase('elsewhere')).toBeUndefined();
    expect(
      sortDatabases([{ name: 'zeta' }, { name: 'be-music-replays' }, { name: 'alpha' }, { name: 'be-music' }]).map(
        (database) => database.name,
      ),
    ).toEqual(['be-music', 'be-music-replays', 'alpha', 'zeta']);
  });

  test('prints IndexedDB keys', () => {
    expect(formatKey('chart:abc#0')).toBe('chart:abc#0');
    expect(formatKey(3)).toBe('3');
    expect(formatKey(new Date(Date.UTC(2026, 9, 26)))).toBe('2026-10-26T00:00:00.000Z');
    expect(formatKey(['a', 1])).toBe('[a, 1]');
    expect(formatKey(new Uint8Array(4).buffer)).toBe('Binary key, 4 B');
  });
});

test('the local data viewer shows the full record count with a limited, correctly paired preview', async () => {
  const factory = new IDBFactory();
  await new Promise<void>((resolve, reject) => {
    const open = factory.open('be-music-charts', 2);
    open.onupgradeneeded = () => {
      const charts = open.result.createObjectStore('parsedCharts');
      charts.put({ title: 'Last in key order' }, 'z:bms');
      charts.put({ title: 'First in key order' }, 'a:bms');
      charts.put({ title: 'Second in key order' }, 'b:bms');
    };
    open.onsuccess = () => {
      open.result.close();
      resolve();
    };
    open.onerror = () => reject(open.error);
  });

  const databases = await readIndexedDB(factory, 2);
  expect(databases).toMatchObject([
    {
      name: 'be-music-charts',
      version: 2,
      stores: [
        {
          name: 'parsedCharts',
          count: 3,
          records: [
            { key: 'a:bms', value: { title: 'First in key order' } },
            { key: 'b:bms', value: { title: 'Second in key order' } },
          ],
        },
      ],
    },
  ]);
});
