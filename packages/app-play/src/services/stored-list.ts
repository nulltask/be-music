// The lists the player edits (the Bemuse servers, the difficulty tables, the external sources) and the favourites, each
// kept under `localStorage` keys every open tab writes. An edit is a function of the value and is made to the value as it
// is stored at that moment. There is no way to store a value as such: a page that wrote back the list it drew would undo
// what another tab, or the account's other browsers, added since.
import { SharedStore, withPageLock, type ExclusiveRun, type SharedStorage } from '../shared-store.ts';
import type { PlayerStorage, StorageName, StoragePrefix } from '../player-storage.ts';
import { currentLibraryOwner, storageKey, OPTION_SETTINGS_STORAGE_KEY, UNVERIFIED_OWNER } from './library-owner.ts';

type ReadableStorage = Pick<PlayerStorage, 'getItem'>;
type ListName = Exclude<StorageName, StoragePrefix>;
type ListStorage = SharedStorage;

/**
 * The turn every value here is written in. The options document holds copies of them all and is written with them
 * ({@link afterListsStored}), so they share one.
 */
const inListsTurn: ExclusiveRun = (_key, save) => withPageLock(storageKey(OPTION_SETTINGS_STORAGE_KEY), save);

/** The stores with an edit that waits for the turn. */
const waiting = new Set<SharedStore>();

/**
 * Runs `action` once every edit made so far is stored, in the turn of the one stored last; at once when none waits. For
 * what stores copies of the lists: done before the turn, it would write them over an edit another tab stores in the same
 * instant, and done after the first of two edits, it would miss what another tab stores before the second.
 */
export function afterListsStored(action: () => void): void {
  if (waiting.size === 0) return action();
  // Which one is last is not known yet: a page that was hidden stored its edits early, with their turns still to come.
  const unstored = new Set(waiting);
  for (const store of waiting) {
    store.whenSaved(() => {
      unstored.delete(store);
      if (unstored.size === 0) action();
    });
  }
}

export interface StoredValueOptions<T> {
  /** The value as it is stored, or what stands for one while none is; it does not throw where storage is blocked. */
  readonly read: (storage: ReadableStorage | undefined) => T;
  /** What of a value is kept: a list's valid items, once each. */
  readonly clean: (value: T) => T;
  /** What is stored for a value, by the name of its `localStorage` key. */
  readonly keys: Readonly<Partial<Record<ListName, (value: T) => unknown>>>;
}

interface Kept<T> {
  value: T;
  readonly store: SharedStore;
}

/** A value in browser storage that several tabs edit: plain JSON data. */
export class StoredValue<T> {
  private readonly options: StoredValueOptions<T>;
  private readonly listeners = new Set<() => void>();
  /** The value by the storage it is kept in (this object, where there is none) and by its owner: a page has one of each. */
  private readonly kept = new WeakMap<object, Map<string, Kept<T>>>();

  public constructor(options: StoredValueOptions<T>) {
    this.options = options;
  }

  /** The value as it is stored now, with this page's edits; where storage refuses them, as this visit left it. */
  public current(storage: ReadableStorage | undefined = pageStorage()): T {
    const kept = this.keptIn(storage);
    kept.store.refresh();
    return kept.value;
  }

  /**
   * Makes `edit` to the value as it is stored now, and returns the value it left. The edit is made again when another
   * tab stores its own first. One that answers the value it was given stores nothing.
   */
  public change(edit: (value: T) => T, storage: ListStorage | undefined = pageStorage()): T {
    const before = this.current(storage);
    if (edit(before) === before) return before;
    const kept = this.keptIn(storage);
    kept.store.change(() => {
      kept.value = this.options.clean(edit(kept.value));
    });
    const alreadyWaits = waiting.has(kept.store);
    waiting.add(kept.store);
    kept.store.save();
    if (!alreadyWaits) kept.store.whenSaved(() => waiting.delete(kept.store));
    for (const listener of this.listeners) listener();
    return kept.value;
  }

  /** Calls `listener` whenever the value changes, in this page or in another tab; returns the unsubscribe. */
  public subscribe(listener: () => void): () => void {
    const fromOtherTab = ({ key }: StorageEvent): void => {
      if (key === null || (Object.keys(this.options.keys) as ListName[]).some((name) => storageKey(name) === key))
        listener();
    };
    this.listeners.add(listener);
    globalThis.window?.addEventListener('storage', fromOtherTab);
    return () => {
      this.listeners.delete(listener);
      globalThis.window?.removeEventListener('storage', fromOtherTab);
    };
  }

  private keptIn(storage: ReadableStorage | undefined): Kept<T> {
    const owner = currentLibraryOwner() ?? '';
    let owners = this.kept.get(storage ?? this);
    if (owners === undefined) this.kept.set(storage ?? this, (owners = new Map()));
    let kept = owners.get(owner);
    if (kept === undefined) owners.set(owner, (kept = this.open(storage)));
    return kept;
  }

  /**
   * The value of the current owner in `storage`. Its store sees one text, the value as JSON, whichever keys hold it: the
   * value may come from the options document, and be stored under several keys.
   */
  private open(storage: ReadableStorage | undefined): Kept<T> {
    const { read, keys } = this.options;
    const stores = (Object.entries(keys) as [ListName, (value: T) => unknown][]).map(
      ([name, valueOf]) => [storageKey(name), valueOf] as const,
    );
    // While it is unknown whose value it is, it lasts the visit.
    const stored = currentLibraryOwner() === UNVERIFIED_OWNER ? undefined : storage;
    const text: SharedStorage = {
      getItem: () => JSON.stringify(read(stored)),
      setItem: (_key, value) => {
        for (const [key, valueOf] of stores) {
          (stored as ListStorage).setItem(key, JSON.stringify(valueOf(JSON.parse(value) as T)));
        }
      },
    };
    const kept: { value: T } = { value: read(storage) };
    const store = new SharedStore({
      key: stores[0]![0],
      storage: () => (stored === undefined ? undefined : text),
      read: (value) => {
        kept.value = JSON.parse(value!) as T;
      },
      write: () => JSON.stringify(kept.value),
      exclusive: inListsTurn,
    });
    return Object.assign(kept, { store });
  }
}

/** A list in browser storage that several tabs edit. */
export class StoredList<T> extends StoredValue<readonly T[]> {}

function pageStorage(): SharedStorage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}
