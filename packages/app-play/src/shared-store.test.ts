import { readFileSync } from 'node:fs';
import { describe, expect, test, vi } from 'vite-plus/test';
import type { StorageKey } from './player-storage.ts';
import { storageKey } from './services/library-owner.ts';
import {
  flushSharedStores,
  flushSharedStoresOnLeave,
  SharedMap,
  SharedStore,
  withPageLock,
  type ExclusiveRun,
  type SharedStorage,
} from './shared-store.ts';

/** Saves that wait for no turn, for what does not depend on one. */
const atOnce: ExclusiveRun = (_name, action) => action();

/** A storage of one page or of several, which can be full or blocked. */
function sharedStorage() {
  const values = new Map<string, string>();
  const state = { full: false, blocked: false };
  const storage: SharedStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      if (state.full) throw new Error('full');
      values.set(key, value);
    },
  };
  return {
    values,
    state,
    use: () => {
      if (state.blocked) throw new Error('blocked');
      return storage;
    },
  };
}

/** One tab's list of words under `words`. */
function openTab(use: () => SharedStorage | undefined, exclusive: ExclusiveRun | undefined = atOnce) {
  let words: string[] = [];
  const store = new SharedStore({
    key: 'words' as StorageKey,
    storage: use,
    read: (text) => {
      words = text === null ? [] : text.split(',');
    },
    write: () => words.join(','),
    exclusive,
  });
  const add = (word: string) => store.change(() => words.push(word));
  return { store, add, words: () => words };
}

describe('SharedStore', () => {
  test("makes each change on top of what the other tab stored, and none of this tab's twice", () => {
    const { values, use } = sharedStorage();
    const [first, second] = [openTab(use), openTab(use)];
    first.add('a');
    first.store.save();
    expect(second.words()).toEqual([]);
    expect(second.add('b')).toBe(2);
    second.store.save();
    first.store.refresh();
    expect(first.words()).toEqual(['a', 'b']);
    first.add('c');
    first.store.save();
    first.store.save();
    expect(values.get('words')).toBe('a,b,c');
  });

  test('writes changes that wait, or did not fit, on top of what was stored meanwhile', () => {
    const { values, state, use } = sharedStorage();
    const [first, second] = [openTab(use), openTab(use)];
    first.add('waits');
    second.add('b');
    second.store.save();
    state.full = true;
    first.store.save();
    expect(values.get('words')).toBe('b');
    expect(first.words()).toEqual(['b', 'waits']);
    state.full = false;
    second.add('c');
    second.store.save();
    first.add('d');
    first.store.save();
    expect(values.get('words')).toBe('b,c,waits,d');
  });

  test('empties the value when its key is gone, and lasts the visit where storage is blocked', () => {
    const { values, state, use } = sharedStorage();
    const first = openTab(use);
    first.add('a');
    first.store.save();
    values.clear();
    first.store.refresh();
    expect(first.words()).toEqual([]);
    state.blocked = true;
    first.add('b');
    first.store.save();
    expect(first.words()).toEqual(['b']);
    const without = openTab(() => undefined);
    without.add('c');
    without.store.save();
    without.store.refresh();
    expect(without.words()).toEqual(['c']);
  });
});

describe('SharedStore saves that take turns', () => {
  /** Turns handed out by hand: each saved write waits until `next` lets it run. */
  function turns() {
    const queue: (() => void)[] = [];
    const exclusive: ExclusiveRun = (_name, action) =>
      new Promise<void>((resolve) => {
        queue.push(() => {
          action();
          resolve();
        });
      });
    return { exclusive, queue, next: () => queue.shift()!() };
  }

  test('one save writes every change made while it waits, on top of what the tab before it wrote', () => {
    const { values, use } = sharedStorage();
    const { exclusive, queue, next } = turns();
    const [first, second] = [openTab(use, exclusive), openTab(use, exclusive)];
    first.add('a');
    first.store.save();
    second.add('b');
    second.store.save();
    second.add('c');
    second.store.save();
    expect(queue).toHaveLength(2);
    expect(values.has('words')).toBe(false);
    expect(second.words()).toEqual(['b', 'c']);
    next();
    next();
    expect(values.get('words')).toBe('a,b,c');
    // The next save asks for a turn again.
    first.add('d');
    first.store.save();
    next();
    expect(values.get('words')).toBe('a,b,c,d');
  });

  test('a page put away before its turn writes at once, and its turn repeats nothing', () => {
    const { values, use } = sharedStorage();
    const { exclusive, next } = turns();
    const [first, second] = [openTab(use, exclusive), openTab(use)];
    first.add('a');
    first.store.save();
    second.add('b');
    second.store.save();
    first.store.flush();
    expect(values.get('words')).toBe('b,a');
    second.add('c');
    second.store.save();
    next();
    first.store.flush();
    expect(values.get('words')).toBe('b,a,c');
  });

  test('a refused turn does not keep the value from being written', async () => {
    const { values, use } = sharedStorage();
    const tab = openTab(use, () => Promise.reject(new Error('refused')));
    tab.add('a');
    tab.store.save();
    await Promise.resolve();
    await Promise.resolve();
    expect(values.get('words')).toBe('a');
  });

  test('the page lock keeps two saves apart, long enough for the first to be seen by the other tab', async () => {
    const written: [string, number][] = [];
    const write = (tab: string) => () => void written.push([tab, performance.now()]);
    await Promise.all([withPageLock('words', write('a')), withPageLock('words', write('b'))]);
    expect(written.map(([tab]) => tab)).toEqual(['a', 'b']);
    expect(written[1]![1] - written[0]![1]).toBeGreaterThan(90);
  });

  test('a tab that never gives its turn back keeps the others waiting for two seconds only', async () => {
    let release = (): void => {};
    const held = navigator.locks.request('words', () => new Promise<void>((resolve) => (release = resolve)));
    vi.useFakeTimers();
    try {
      const { values, use } = sharedStorage();
      const tab = openTab(use, withPageLock);
      tab.add('a');
      tab.store.save();
      await vi.advanceTimersByTimeAsync(1_900);
      expect(values.get('words')).toBeUndefined();
      await vi.advanceTimersByTimeAsync(200);
      expect(values.get('words')).toBe('a');
    } finally {
      vi.useRealTimers();
      release();
      await held;
    }
  });

  test('without Web Locks a save runs at once', () => {
    vi.stubGlobal('navigator', {});
    try {
      let ran = false;
      expect(withPageLock('words', () => void (ran = true))).toBeUndefined();
      expect(ran).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("a newer player's document", () => {
  const key = storageKey('be-music.player-totals');
  const newer = '{"version":1,"plays":9}';

  /** One tab's count, stored with the version of `be-music.player-totals`. */
  function openCount(use: () => SharedStorage | undefined) {
    let plays = 0;
    const store = new SharedStore({
      key,
      storage: use,
      read: (text) => {
        plays = text === null ? 0 : (JSON.parse(text) as { plays: number }).plays;
      },
      write: () => JSON.stringify({ version: 0, plays }),
      exclusive: atOnce,
    });
    const add = () => {
      store.change(() => plays++);
      store.save();
    };
    return { store, add, plays: () => plays };
  }

  test('is neither read nor written over, and what is changed beside it lasts the visit', () => {
    const { values, use } = sharedStorage();
    values.set(key, newer);
    const tab = openCount(use);
    expect(tab.plays()).toBe(0);
    tab.add();
    tab.add();
    tab.store.flush();
    expect(tab.plays()).toBe(2);
    expect(values.get(key)).toBe(newer);
  });

  test('that a newer tab stores while this one is open stays as well', () => {
    const { values, use } = sharedStorage();
    const tab = openCount(use);
    tab.add();
    values.set(key, newer);
    tab.add();
    expect(tab.plays()).toBe(2);
    expect(values.get(key)).toBe(newer);
  });

  test('that is gone again leaves room for what was changed meanwhile', () => {
    const { values, use } = sharedStorage();
    values.set(key, newer);
    const tab = openCount(use);
    tab.add();
    values.set(key, '{"version":0,"plays":5}');
    tab.add();
    expect(tab.plays()).toBe(7);
    expect(values.get(key)).toBe('{"version":0,"plays":7}');
  });
});

describe('SharedMap', () => {
  const openMap = (use: () => SharedStorage | undefined) =>
    new SharedMap<number>({
      key: 'levels' as StorageKey,
      storage: use,
      parse: (text) => new Map(Object.entries(JSON.parse(text ?? '{}') as Record<string, number>)),
      serialize: (entries) => JSON.stringify(Object.fromEntries(entries)),
      exclusive: atOnce,
    });

  test('tabs keep the entries the others changed', () => {
    const { values, use } = sharedStorage();
    const [first, second] = [openMap(use), openMap(use)];
    first.change((levels) => levels.set('a', 1));
    second.change((levels) => levels.set('b', 2));
    expect(values.get('levels')).toBe('{"a":1,"b":2}');
    first.change((levels) => levels.delete('a'));
    second.change((levels) => levels.set('c', 3));
    expect(values.get('levels')).toBe('{"b":2,"c":3}');
    // An entry is read as this page last saw it, all of them as they are stored.
    expect(first.get('c')).toBeUndefined();
    expect([...first.current]).toEqual([
      ['b', 2],
      ['c', 3],
    ]);
    expect(first.get('c')).toBe(3);
  });

  test('keeps the entries for the visit where storage is blocked', () => {
    const map = openMap(() => undefined);
    map.change((levels) => levels.set('a', 1));
    map.change((levels) => levels.set('b', 2));
    expect([...map.current.keys()]).toEqual(['a', 'b']);
  });
});

describe('the page', () => {
  /** What two tabs see of one storage where a write reaches the other tab only later, as in Safari. */
  function lateStorage(delayMs: number) {
    const stored = new Map<string, string>();
    const tab = (): SharedStorage => {
      const own = new Map<string, { value: string; until: number }>();
      return {
        getItem: (key) => {
          const mine = own.get(key);
          if (mine !== undefined && performance.now() < mine.until) return mine.value;
          return seenBy(key);
        },
        setItem: (key, value) => {
          const until = performance.now() + delayMs;
          own.set(key, { value, until });
          setTimeout(() => stored.set(key, value), delayMs);
        },
      };
    };
    const seenBy = (key: string) => stored.get(key) ?? null;
    return { stored, tab };
  }

  const openMap = (storage: SharedStorage) =>
    new SharedMap<number>({
      key: 'levels' as StorageKey,
      storage: () => storage,
      parse: (text) => new Map(Object.entries(JSON.parse(text ?? '{}') as Record<string, number>)),
      serialize: (entries) => JSON.stringify(Object.fromEntries(entries)),
    });

  test('keeps what two tabs change in the same instant, without either asking for a lock', async () => {
    const { stored, tab } = lateStorage(20);
    const [first, second] = [openMap(tab()), openMap(tab())];
    first.change((levels) => levels.set('a', 1));
    second.change((levels) => levels.set('b', 2));
    // Each has its own change at once, whenever it is stored.
    expect([first.get('a'), second.get('b')]).toEqual([1, 2]);
    expect([...second.current]).toEqual([['b', 2]]);
    await vi.waitFor(() => expect(JSON.parse(stored.get('levels') ?? '{}')).toEqual({ a: 1, b: 2 }));
  });

  test('stores what waits in every store as it is put away or hidden', () => {
    const page = Object.assign(new EventTarget(), {
      document: Object.assign(new EventTarget(), { visibilityState: 'visible' }),
    });
    flushSharedStoresOnLeave(page as unknown as Window);
    const never: ExclusiveRun = () => new Promise(() => {});
    const { values, use } = sharedStorage();
    const tab = openTab(use, never);
    const other = sharedStorage();
    const otherTab = openTab(other.use, never);
    tab.add('a');
    tab.store.save();
    otherTab.add('b');
    page.document.dispatchEvent(new Event('visibilitychange'));
    expect(values.size).toBe(0);
    page.document.visibilityState = 'hidden';
    page.document.dispatchEvent(new Event('visibilitychange'));
    // A change nothing saved yet goes with it: the Bemuse file list waits before it asks to be saved.
    expect([values.get('words'), other.values.get('words')]).toEqual(['a', 'b']);
    tab.add('c');
    page.dispatchEvent(new Event('pagehide'));
    expect(values.get('words')).toBe('a,c');
    values.set('words', 'elsewhere');
    page.dispatchEvent(new Event('pagehide'));
    expect(values.get('words')).toBe('elsewhere');
  });

  test('main.ts flushes the stores before the settings, which a stored list adds to', () => {
    const main = readFileSync(`${import.meta.dirname}/main.ts`, 'utf8');
    const [stores, settings] = [
      main.indexOf('flushSharedStoresOnLeave(window)'),
      main.indexOf('optionSettingsSync.flush()'),
    ];
    expect(stores).toBeGreaterThan(0);
    expect(settings).toBeGreaterThan(stores);
  });
});

describe('SharedStore.whenSaved', () => {
  test('runs in the turn of the save that waits, at once when none does, and once for a page that goes', () => {
    const { values, state, use } = sharedStorage();
    let turn: (() => void) | undefined;
    const tab = openTab(use, (_name, action) => {
      turn = action;
      return new Promise(() => {});
    });
    const seen: (string | undefined)[] = [];
    const note = () => void seen.push(values.get('words'));
    tab.store.whenSaved(note);
    expect(seen).toEqual([undefined]);
    tab.add('a');
    tab.store.save();
    tab.store.whenSaved(note);
    expect(seen).toHaveLength(1);
    turn!();
    expect(seen).toEqual([undefined, 'a']);
    tab.add('b');
    tab.store.save();
    tab.store.whenSaved(note);
    flushSharedStores();
    turn!();
    expect(seen).toEqual([undefined, 'a', 'a,b']);
    // Storage that refuses the value does not hold up what follows it.
    state.full = true;
    tab.add('c');
    tab.store.save();
    tab.store.whenSaved(note);
    turn!();
    expect(seen).toHaveLength(4);
    state.full = false;
    flushSharedStores();
  });
});
