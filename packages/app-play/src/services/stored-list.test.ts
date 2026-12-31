import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { storageKey, setLibraryOwner, UNVERIFIED_OWNER } from './library-owner.ts';
import { StoredList } from './stored-list.ts';

// Without Web Locks a change is stored at once: these tests follow what one tab reads of another, not whose turn it is.
beforeEach(() => vi.stubGlobal('navigator', {}));
afterEach(() => void vi.unstubAllGlobals());

afterEach(() => setLibraryOwner(undefined));

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => void values.set(key, value)),
  };
}

/** Two keys of the account, which these tests keep a list of words and its length under. */
const WORDS = 'be-music.bemuse-server-urls';
const COUNT = 'be-music.course-table-urls';

/** A list of words, with how many there are under a second key. */
const wordList = () =>
  new StoredList<string>({
    read: (storage) => {
      try {
        return JSON.parse(storage?.getItem(storageKey(WORDS)) ?? '["default"]') as string[];
      } catch {
        return ['default'];
      }
    },
    clean: (words) => [...new Set(words)].filter((word) => word !== ''),
    keys: { [WORDS]: (words) => words, [COUNT]: (words) => words.length },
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
    expect(storage.values.get(COUNT)).toBe('2');
  });

  test('stores each owner’s list under a key of its own', () => {
    const storage = memoryStorage();
    const list = wordList();
    setLibraryOwner('guest');
    list.change(() => ['guest'], storage);
    setLibraryOwner('account-a');
    expect(list.current(storage)).toEqual(['default']);
    expect([...storage.values.keys()]).toEqual([`be-music.owner:guest:${WORDS}`, `be-music.owner:guest:${COUNT}`]);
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
    expect(storage.values.get(WORDS)).toBe('["default","a","b"]');
    storage.values.set(WORDS, '["elsewhere"]');
    expect(list.current(storage)).toEqual(['elsewhere']);
  });
});

describe('two tabs that edit in the same instant', () => {
  /** How long the browser takes to show a tab what another one wrote. */
  const LATE_MS = 20;

  /** One tab: its own copy of the player's modules, and the storage as it sees it. */
  async function openTab(stored: Map<string, string>) {
    vi.resetModules();
    const { setLibraryOwner: signIn } = await import('./library-owner.ts');
    const { afterListsStored } = await import('./stored-list.ts');
    const { mergeFavoriteEdits, storedFavorites } = await import('./favorites-storage.ts');
    const { bemuseServerList } = await import('../bemuse-server.ts');
    const { checkOptionSettings, readStoredOptionSettings, writeOptionSettings } =
      await import('../option-settings.ts');
    signIn('guest');
    const own = new Map<string, { value: string; until: number }>();
    const storage = {
      getItem: (key: string) => {
        const mine = own.get(key);
        return mine !== undefined && performance.now() < mine.until ? mine.value : (stored.get(key) ?? null);
      },
      setItem: (key: string, value: string) => {
        own.set(key, { value, until: performance.now() + LATE_MS });
        setTimeout(() => stored.set(key, value), LATE_MS);
      },
    };
    let updatedAt = 0;
    /** The settings document, with its copies of the lists, as `OptionsDialog.scheduleSettingsSave` writes it. */
    const saveSettings = () =>
      afterListsStored(() => {
        const favorites = storedFavorites.current(storage);
        const bemuseServerURLs = [...bemuseServerList.current(storage)];
        writeOptionSettings({ version: 0, updatedAt: ++updatedAt, settings: { favorites, bemuseServerURLs } }, storage);
      });
    return {
      favorites: () => storedFavorites.current(storage).charts,
      servers: () => bemuseServerList.current(storage),
      settings: () => checkOptionSettings(readStoredOptionSettings(storage)?.settings ?? {}),
      mark(id: string) {
        const none = { music: [], charts: [] };
        storedFavorites.change((latest) => mergeFavoriteEdits(none, { music: [], charts: [id] }, latest), storage);
        saveSettings();
      },
      addServer(url: string, { save = true } = {}) {
        bemuseServerList.change((servers) => [...servers, url], storage);
        if (save) saveSettings();
      },
    };
  }

  test('both keep their edits, of one list or of two, in the settings as well', async () => {
    vi.unstubAllGlobals();
    const stored = new Map<string, string>();
    const [first, second] = [await openTab(stored), await openTab(stored)];
    first.mark('a');
    second.mark('b');
    second.addServer('https://added.example.org/index.json');
    // Each shows its own edit at once.
    expect([first.favorites(), second.favorites()]).toEqual([['a'], ['b']]);
    expect(second.servers()).toContain('https://added.example.org/index.json');
    await vi.waitFor(() => {
      for (const tab of [first, second]) {
        expect(tab.favorites()).toEqual(['a', 'b']);
        expect(tab.servers()).toContain('https://added.example.org/index.json');
        expect(tab.settings().favorites?.charts).toEqual(['a', 'b']);
        expect(tab.settings().bemuseServerURLs).toContain('https://added.example.org/index.json');
      }
    });
    // Each tab reads the modules anew, which takes a busy machine a while.
  }, 30_000);

  test('an edit of one list survives the settings another tab saves with its edit of another', async () => {
    vi.unstubAllGlobals();
    const stored = new Map<string, string>();
    const [first, second] = [await openTab(stored), await openTab(stored)];
    first.addServer('https://added.example.org/index.json');
    second.mark('b');
    await vi.waitFor(() => expect(first.settings().favorites?.charts).toEqual(['b']));
    for (const tab of [first, second]) {
      expect(tab.servers()).toContain('https://added.example.org/index.json');
      expect(tab.settings().bemuseServerURLs).toContain('https://added.example.org/index.json');
    }
  }, 30_000);

  test('the settings saved with edits of two lists have what another tab stored between the two', async () => {
    vi.unstubAllGlobals();
    const stored = new Map<string, string>();
    const [first, second] = [await openTab(stored), await openTab(stored)];
    first.addServer('https://first.example.org/index.json', { save: false });
    second.addServer('https://second.example.org/index.json', { save: false });
    first.mark('a');
    await vi.waitFor(() => {
      for (const tab of [first, second]) {
        expect(tab.settings().favorites?.charts).toEqual(['a']);
        expect(tab.settings().bemuseServerURLs).toEqual(tab.servers());
        expect(tab.servers()).toContain('https://second.example.org/index.json');
      }
    });
  }, 30_000);

  test('what follows the edits waits for all of them, in whichever order their turns come', async () => {
    vi.unstubAllGlobals();
    vi.resetModules();
    const { afterListsStored, StoredList: List } = await import('./stored-list.ts');
    const { flushSharedStores } = await import('../shared-store.ts');
    const storage = memoryStorage();
    const [one, two] = ([WORDS, COUNT] as const).map(
      (key) =>
        new List<string>({
          read: (from) => JSON.parse(from?.getItem(storageKey(key)) ?? '[]') as string[],
          clean: (items) => [...items],
          keys: { [key]: (items: readonly string[]) => items },
        }),
    );
    one!.change((items) => [...items, 'a'], storage);
    two!.change((items) => [...items, 'a'], storage);
    // The page is hidden, which stores both early, and comes back before their turns do.
    flushSharedStores();
    two!.change((items) => [...items, 'b'], storage);
    one!.change((items) => [...items, 'b'], storage);
    const action = vi.fn(() => [...storage.values.values()]);
    afterListsStored(action);
    expect(action).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(action).toHaveBeenCalled());
    expect(action.mock.results).toEqual([{ type: 'return', value: ['["a","b"]', '["a","b"]'] }]);
  });

  test('the Options dialog saves the settings so', () => {
    const dialog = readFileSync(`${import.meta.dirname}/../ui/options/index.ts`, 'utf8');
    expect(dialog.match(/optionSettingsSync\.save\(/g)).toHaveLength(1);
    expect(dialog).toMatch(/afterListsStored\(\(\) => \{\s+optionSettingsSync\.save\(/);
  });

  test('the settings are written at once while no edit waits', async () => {
    const tab = await openTab(new Map());
    const { afterListsStored } = await import('./stored-list.ts');
    const action = vi.fn();
    afterListsStored(action);
    expect(action).toHaveBeenCalledOnce();
    expect(tab.favorites()).toEqual([]);
  });
});
