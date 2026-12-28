import { setLibraryOwner, UNVERIFIED_OWNER, libraryKey } from './services/library-owner.ts';
import { describe, expect, test } from 'vite-plus/test';
import {
  parseStoredSelectPosition,
  readStoredSelectPosition,
  SELECT_POSITION_STORAGE_KEY,
  selectPositionOf,
  storeSelectPosition,
} from './select-position-storage.ts';

function memoryStorage(initial: Record<string, string> = {}): Pick<Storage, 'getItem' | 'setItem'> & {
  values: Map<string, string>;
} {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
  };
}

const position = { folderPath: ['Insane BMS', '★12'], cursors: [3, 1, 7], focusKey: 'chart:abc' };

describe('select position storage', () => {
  test('keeps only the position: the folders, the cursors and the bar under the cursor', () => {
    expect(
      selectPositionOf({
        ...position,
        searchText: 'level:12',
        list: { sort: 'TITLE' },
        favorites: { music: ['m'], charts: ['c'] },
      }),
    ).toEqual(position);
  });

  test('restores other key filters without copying searches or invalid sorts', () => {
    const place = { ...position, courseView: true as const, list: { keysFilter: 'KEYS_7', sort: 'LEVEL' } as const };
    const saved = {
      ...position,
      keyPositions: [{ ...place, searchText: 'no' }, null, { ...place, list: { keysFilter: 'ALL', sort: 'BAD' } }],
    };
    expect(parseStoredSelectPosition(JSON.stringify(saved))).toEqual({ ...position, keyPositions: [place] });
    expect(selectPositionOf({ ...position, keyPositions: [place] })).toEqual({ ...position, keyPositions: [place] });
  });

  test('keeps nothing when no bar is under the cursor', () => {
    expect(selectPositionOf(undefined)).toBeUndefined();
    expect(selectPositionOf({ folderPath: [], cursors: [0] })).toBeUndefined();
  });

  test('stores a position and reads it back', () => {
    const storage = memoryStorage();
    storeSelectPosition({ ...position, searchText: 'x' }, storage);
    expect(JSON.parse(storage.values.get(SELECT_POSITION_STORAGE_KEY)!)).toEqual(position);
    expect(readStoredSelectPosition(storage)).toEqual(position);
  });

  test('a snapshot with no bar under the cursor keeps the stored position', () => {
    const storage = memoryStorage({ [SELECT_POSITION_STORAGE_KEY]: JSON.stringify(position) });
    storeSelectPosition({ folderPath: [], cursors: [0] }, storage);
    storeSelectPosition(undefined, storage);
    expect(readStoredSelectPosition(storage)).toEqual(position);
  });

  test.each([
    ['missing', null],
    ['empty', ''],
    ['not JSON', '{'],
    ['not an object', '"x"'],
    ['labels not strings', JSON.stringify({ ...position, folderPath: [1] })],
    ['a cursor per depth missing', JSON.stringify({ ...position, cursors: [3, 1] })],
    ['a negative cursor', JSON.stringify({ ...position, cursors: [3, -1, 7] })],
    ['a fractional cursor', JSON.stringify({ ...position, cursors: [3, 1.5, 7] })],
    ['no bar key', JSON.stringify({ folderPath: [], cursors: [0] })],
  ])('reads nothing from a stored value that is %s', (_name, raw) => {
    expect(parseStoredSelectPosition(raw)).toBeUndefined();
  });

  test('reads nothing and writes nothing when storage is blocked', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readStoredSelectPosition(blocked)).toBeUndefined();
    expect(() => storeSelectPosition(position, blocked)).not.toThrow();
  });
});

test('round trips folder sorts and ignores malformed entries', () => {
  const key = JSON.stringify(['ALL', 'Library']);
  const saved = { ...position, folderSorts: [[key, 'TITLE'] as const] };
  expect(parseStoredSelectPosition(JSON.stringify(selectPositionOf(saved)))).toEqual(saved);
  expect(
    parseStoredSelectPosition(JSON.stringify({ ...position, folderSorts: [null, [key, 'unknown'], [3, 'LEVEL']] })),
  ).toEqual(position);
});

test('retains both views for all supported key filters', () => {
  const keyPositions = [
    'ALL',
    'KEYS_5',
    'KEYS_7',
    'KEYS_10',
    'KEYS_14',
    'KEYS_9',
    'KEYS_24',
    'KEYS_48',
    'KEYS_6',
    'KEYS_70',
  ].flatMap((keysFilter) =>
    [{}, { courseView: true }].map((view) => ({ ...position, ...view, list: { keysFilter, sort: 'LEVEL' } })),
  );
  expect(parseStoredSelectPosition(JSON.stringify({ ...position, keyPositions }))?.keyPositions).toEqual(keyPositions);
});

test('keeps only bounded, valid folder locations, without filters, searches or favorites', () => {
  const entry = {
    ...position,
    searchText: 'omitted',
    favorites: { charts: ['secret'] },
    folderFilter: { text: 'private' },
  };
  const raw = {
    ...position,
    folderPositions: [null, ['bad', {}], ['bad-index', { ...entry, cursors: [-1, 1, 7] }], ['Library', entry]],
  };
  const saved = { ...position, folderPositions: [['Library', position]] };
  expect(parseStoredSelectPosition(JSON.stringify(raw))).toEqual(saved);
  const storage = memoryStorage();
  storeSelectPosition(
    { ...position, folderPositions: Array.from({ length: 130 }, (_, i) => [String(i), entry] as const) },
    storage,
  );
  const result = readStoredSelectPosition(storage);
  expect(result?.folderPositions).toHaveLength(128);
  expect(result?.folderPositions?.[0]).toEqual(['2', position]);
});

test('isolates locations across accounts and never uses a shared unverified location', () => {
  const storage = memoryStorage();
  const saved = { ...position, folderPositions: [['ALL', position] as const] };
  try {
    setLibraryOwner('account-alice');
    storeSelectPosition(saved, storage);
    setLibraryOwner('account-bob');
    expect(readStoredSelectPosition(storage)).toBeUndefined();
    setLibraryOwner('guest');
    expect(readStoredSelectPosition(storage)).toBeUndefined();
    setLibraryOwner(UNVERIFIED_OWNER);
    const key = libraryKey(SELECT_POSITION_STORAGE_KEY);
    storage.setItem(key, JSON.stringify(position));
    expect(readStoredSelectPosition(storage)).toBeUndefined();
    storeSelectPosition(saved, storage);
    expect(storage.getItem(key)).toBe(JSON.stringify(position));
    setLibraryOwner('account-alice');
    expect(readStoredSelectPosition(storage)).toEqual(saved);
  } finally {
    setLibraryOwner(undefined);
  }
});
