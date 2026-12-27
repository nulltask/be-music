import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { libraryKey, setLibraryOwner, UNVERIFIED_OWNER } from './library-owner.ts';
import { StoredList } from './stored-list.ts';

afterEach(() => setLibraryOwner(undefined));

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => void values.set(key, value)),
  };
}

/** A list of words, with how many there are under a second key. */
const wordList = () =>
  new StoredList<string>({
    read: (storage) => {
      try {
        return JSON.parse(storage?.getItem(libraryKey('words')) ?? '["default"]') as string[];
      } catch {
        return ['default'];
      }
    },
    clean: (words) => [...new Set(words)].filter((word) => word !== ''),
    keys: { words: (words) => words, count: (words) => words.length },
  });

describe('StoredList', () => {
  test('makes an edit to the list as it is stored now, which another tab may have changed', () => {
    const storage = memoryStorage();
    const [here, there] = [wordList(), wordList()];
    expect(here.current(storage)).toEqual(['default']);
    there.change((words) => [...words, 'there'], storage);
    expect(here.change((words) => [...words, 'here', ''], storage)).toEqual(['default', 'there', 'here']);
    expect(there.change((words) => words.filter((word) => word !== 'default'), storage)).toEqual(['there', 'here']);
    expect(here.current(storage)).toEqual(['there', 'here']);
    expect(storage.values.get('count')).toBe('2');
  });

  test('stores each owner’s list under a key of its own', () => {
    const storage = memoryStorage();
    const list = wordList();
    setLibraryOwner('guest');
    list.change(() => ['guest'], storage);
    setLibraryOwner('account-a');
    expect(list.current(storage)).toEqual(['default']);
    expect([...storage.values.keys()]).toEqual(['be-music.owner:guest:words', 'be-music.owner:guest:count']);
  });

  test('tells its listeners about each change, and about none when the edit left the list alone', () => {
    const storage = memoryStorage();
    const list = wordList();
    const listener = vi.fn();
    const stop = list.subscribe(listener);
    list.change((words) => words, storage);
    expect(listener).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
    list.change(() => [], storage);
    expect(listener).toHaveBeenCalledOnce();
    stop();
    list.change(() => ['a'], storage);
    expect(listener).toHaveBeenCalledOnce();
  });

  test('keeps every edit of the visit where the list cannot be stored', () => {
    const full = { getItem: () => null, setItem: () => void expect.fail('full') };
    const unverified = memoryStorage();
    for (const [storage, owner] of [
      [full, 'guest'],
      [undefined, 'guest'],
      [unverified, UNVERIFIED_OWNER],
    ] as const) {
      setLibraryOwner(owner);
      const list = wordList();
      list.change((words) => [...words, 'a'], storage);
      list.change((words) => [...words, 'b'], storage);
      expect(list.current(storage)).toEqual(['default', 'a', 'b']);
    }
    expect(unverified.setItem).not.toHaveBeenCalled();
  });

  test('goes back to the stored list once an edit is stored', () => {
    const storage = memoryStorage();
    const list = wordList();
    storage.setItem.mockImplementationOnce(() => {
      throw new Error('full');
    });
    list.change((words) => [...words, 'a'], storage);
    expect(storage.values.size).toBe(0);
    list.change((words) => [...words, 'b'], storage);
    expect(storage.values.get('words')).toBe('["default","a","b"]');
    storage.values.set('words', '["elsewhere"]');
    expect(list.current(storage)).toEqual(['elsewhere']);
  });
});
