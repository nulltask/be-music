import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, test } from 'vite-plus/test';
import { DEVICE_SETTINGS, FORMER_SHARED_KEYS } from './device-settings.ts';
import {
  CACHES,
  clearOptionKeys,
  DATA_STORAGE_KEYS,
  DATABASES,
  isFromNewerPlayer,
  OPTION_STORAGE_KEYS,
  type PlayerStorage,
} from './player-storage.ts';
import {
  databaseName,
  registeredKey,
  setLibraryOwner,
  storageKey,
  UNVERIFIED_OWNER,
  valuesOf,
} from './services/library-owner.ts';

afterEach(() => setLibraryOwner(undefined));

function storage(keys: readonly string[]): PlayerStorage & { values: Map<string, string> } {
  const values = new Map(keys.map((key) => [key, 'x']));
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

test('clears the keys that hold options, and no other', () => {
  const kept = [...Object.keys(DATA_STORAGE_KEYS), 'be-music.a-key-added-later', 'other-app.key'];
  const source = storage([...Object.keys(OPTION_STORAGE_KEYS), ...kept]);
  expect(clearOptionKeys(source)).toBe(Object.keys(OPTION_STORAGE_KEYS).length);
  expect([...source.values.keys()]).toEqual(kept);
});

test('no key is on both lists', () => {
  expect(Object.keys(OPTION_STORAGE_KEYS).filter((key) => key in DATA_STORAGE_KEYS)).toEqual([]);
});

test('clears every option kept beside the document', () => {
  const source = storage([...DEVICE_SETTINGS, ...FORMER_SHARED_KEYS].map(({ key }) => key));
  clearOptionKeys(source);
  expect(source.length).toBe(0);
});

test('does nothing on blocked storage', () => {
  const blocked = {
    ...storage([]),
    getItem: () => {
      throw new Error('blocked');
    },
  };
  expect(clearOptionKeys(blocked)).toBe(0);
});

describe('a stored name', () => {
  test("has the owner in it when the value is the account's, and is the registry's own when it is the device's", () => {
    setLibraryOwner('account-a');
    expect(storageKey('be-music.favorites')).toBe('be-music.owner:account-a:be-music.favorites');
    expect(storageKey('be-music.source-added:', 'abc')).toBe('be-music.owner:account-a:be-music.source-added:abc');
    expect(storageKey('be-music.volumes')).toBe('be-music.volumes');
    expect(databaseName('be-music-recent-plays')).toBe('be-music-recent-plays:account-a');
    expect(databaseName('be-music-replays')).toBe('be-music-replays');
  });

  test("leads back to its entry, for the page's owner alone", () => {
    setLibraryOwner('account-a');
    const [own, discovery] = [
      storageKey('be-music.favorites'),
      storageKey('be-music.discovery:', 'https://a.example.com'),
    ];
    expect(registeredKey(own)).toBe(DATA_STORAGE_KEYS['be-music.favorites']);
    expect(registeredKey(discovery)).toBe(DATA_STORAGE_KEYS['be-music.discovery:']);
    expect(registeredKey('be-music.volumes')).toBe(OPTION_STORAGE_KEYS['be-music.volumes']);
    setLibraryOwner('account-b');
    expect(registeredKey(own)).toBeUndefined();
    expect(registeredKey('other-app.key')).toBeUndefined();
  });

  test("is found again for another owner, and only what is that owner's and registered", () => {
    const [favorites, discovery] = ['be-music.favorites', 'be-music.discovery:https://a.example.com'].map(
      (name) => `be-music.owner:account-g:${name}`,
    );
    const others = ['be-music.owner:account-gg:be-music.favorites', 'be-music.favorites'];
    const source = storage([favorites!, discovery!, 'be-music.owner:account-g:be-music.added-later', ...others]);
    expect(valuesOf('account-g', source)).toEqual([
      { name: 'be-music.favorites', detail: '', key: favorites },
      { name: 'be-music.discovery:', detail: 'https://a.example.com', key: discovery },
    ]);
  });

  test("an account's database has none while the owner is unknown", () => {
    expect(databaseName('be-music-recent-plays')).toBeUndefined();
    setLibraryOwner(UNVERIFIED_OWNER);
    expect(databaseName('be-music-recent-plays')).toBeUndefined();
  });
});

test.each([
  ['{"version":0,"plays":1}', false],
  ['{"version":3}', false],
  ['{"version":4}', true],
  ['{ "plays": 1, "version": 5 }', true],
  ['{"version":"5"}', false],
  ['{"plays":1}', false],
  ['{', false],
  ['null', false],
  ['', false],
  [null, false],
])('a document %s is a newer player’s: %s', (text, newer) => {
  expect(isFromNewerPlayer(text, { version: 0, firstStable: 4 })).toBe(newer);
});

describe('the sources of the player', () => {
  /** The two that make the names, and the one that lists what a browser holds, whatever its name. */
  const REGISTRY = ['player-storage.ts', 'services/library-owner.ts'];
  const VIEWER = ['local-data-panel.ts', 'services/local-data.ts'];
  const sources = readdirSync(import.meta.dirname, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
    .map((file) => ({ file, source: readFileSync(`${import.meta.dirname}/${file}`, 'utf8') }));
  const others = sources.filter(({ file }) => !REGISTRY.includes(file) && !VIEWER.includes(file));

  // The types take a registered name only. What would go around them:
  test.each([
    ['a storage called itself, by any text', /\b(?:local|session)Storage(?:\?\.|\.|\[)\s*\w/],
    ['a storage of the DOM type, whose keys are any text', /(?::\s*|<)Storage\b/],
    ['a key made by hand', /\bas (?:unknown as )?StorageKey\b/],
    ['a database opened by any name', /\b(?:indexedDB|factory)\??\.(?:open|deleteDatabase)\(/],
    ['a cache opened by any name', /\bcaches\??\.open\(|(?::\s*)CacheStorage\b/],
    ['storage of the tab, which has no list', /\bsessionStorage\b/],
  ])('have no place with %s', (_what, pattern) => {
    expect(others.filter(({ source }) => pattern.test(source)).map(({ file }) => file)).toEqual([]);
  });

  test('use every database and cache of the registry', () => {
    const text = others.map(({ source }) => source).join('\n');
    const caches = Object.entries(CACHES).map(([name, { version }]) =>
      typeof version === 'number' ? `${name}${version}'` : name,
    );
    const databases = Object.keys(DATABASES).map((name) => `'${name}'`);
    expect([...databases, ...caches].filter((name) => !text.includes(name))).toEqual([]);
  });
});
