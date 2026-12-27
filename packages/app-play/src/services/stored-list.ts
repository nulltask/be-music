// A list the player edits (the Bemuse servers, the difficulty tables, the external sources), kept under a `localStorage`
// key every open tab writes. An edit is a function of the list and is made to the list as it is stored at that moment.
// There is no way to store a list as such: a page that wrote back the list it drew would undo what another tab, or the
// account's other browsers, added since.
import { currentLibraryOwner, libraryKey, UNVERIFIED_OWNER } from './library-owner.ts';

type ReadableStorage = Pick<Storage, 'getItem'>;
type ListStorage = Pick<Storage, 'getItem' | 'setItem'>;

export interface StoredListOptions<T> {
  /** The list as it is stored, or what stands for one while none is; it does not throw where storage is blocked. */
  readonly read: (storage: ReadableStorage | undefined) => T[];
  /** What of a list is kept: its valid items, once each. */
  readonly clean: (items: readonly T[]) => T[];
  /** What is stored for a list, by `localStorage` key (the owner's scope is added). */
  readonly keys: Readonly<Record<string, (items: readonly T[]) => unknown>>;
}

/** A list in browser storage that several tabs edit. */
export class StoredList<T> {
  private readonly options: StoredListOptions<T>;
  private readonly listeners = new Set<() => void>();
  /** The list of this visit, by the storage that did not take it (this object, where there is none). */
  private readonly unsaved = new WeakMap<object, T[]>();

  public constructor(options: StoredListOptions<T>) {
    this.options = options;
  }

  /** The list as it is stored now; where storage refuses it, as this visit left it. */
  public current(storage: ReadableStorage | undefined = pageStorage()): T[] {
    return this.unsaved.get(storage ?? this) ?? this.options.read(storage);
  }

  /**
   * Makes `edit` to the list as it is stored now, and returns the list it left. An edit that answers the list it was
   * given stores nothing.
   */
  public change(
    edit: (items: readonly T[]) => readonly T[],
    storage: ListStorage | undefined = pageStorage(),
  ): readonly T[] {
    const before = this.current(storage);
    const edited = edit(before);
    if (edited === before) return before;
    const items = this.options.clean(edited);
    if (this.store(items, storage)) this.unsaved.delete(storage ?? this);
    else this.unsaved.set(storage ?? this, items);
    for (const listener of this.listeners) listener();
    return items;
  }

  /** Calls `listener` whenever the list changes, in this page or in another tab; returns the unsubscribe. */
  public subscribe(listener: () => void): () => void {
    const fromOtherTab = ({ key }: StorageEvent): void => {
      if (key === null || Object.keys(this.options.keys).some((name) => libraryKey(name) === key)) listener();
    };
    this.listeners.add(listener);
    globalThis.window?.addEventListener('storage', fromOtherTab);
    return () => {
      this.listeners.delete(listener);
      globalThis.window?.removeEventListener('storage', fromOtherTab);
    };
  }

  /** Whether `items` are stored now: not in a private window, nor while it is unknown whose list it is. */
  private store(items: readonly T[], storage: ListStorage | undefined): boolean {
    if (storage === undefined || currentLibraryOwner() === UNVERIFIED_OWNER) return false;
    try {
      for (const [key, valueOf] of Object.entries(this.options.keys)) {
        storage.setItem(libraryKey(key), JSON.stringify(valueOf(items)));
      }
      return true;
    } catch {
      return false;
    }
  }
}

function pageStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}
