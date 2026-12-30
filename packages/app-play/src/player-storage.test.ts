import { expect, test } from 'vite-plus/test';
import { DEVICE_SETTINGS, FORMER_SHARED_KEYS } from './device-settings.ts';
import { clearOptionKeys, DATA_STORAGE_KEYS, OPTION_STORAGE_KEYS, type PlayerStorage } from './player-storage.ts';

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
