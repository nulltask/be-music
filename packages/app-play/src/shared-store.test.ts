import { describe, expect, test } from 'vite-plus/test';
import { SharedStore, type SharedStorage } from './shared-store.ts';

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
function openTab(use: () => SharedStorage | undefined) {
  let words: string[] = [];
  const store = new SharedStore({
    key: 'words',
    storage: use,
    read: (text) => {
      words = text === null ? [] : text.split(',');
    },
    write: () => words.join(','),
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
