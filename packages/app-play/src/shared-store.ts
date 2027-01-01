// A value held in memory and kept in one storage key, which every open tab of the player writes. A tab that wrote back
// what it read when it opened would undo what the others kept since, so the stored value is the one that counts: before
// each change it is read again when another tab wrote it, and the change is made on top of it. Reading and writing are two
// steps, so tabs that save at the same instant take turns through a lock (`withPageLock`). A value is therefore stored a
// moment after it changed: read it from its store, which has the change at once, and not from storage. A document that a
// newer player wrote is left as it is (`isFromNewerPlayer`): the changes made here then last the visit.
import { isFromNewerPlayer, type PlayerStorage, type StorageKey } from './player-storage.ts';
import { registeredKey } from './services/library-owner.ts';

/** The part of `localStorage` a {@link SharedStore} uses. */
export type SharedStorage = Pick<PlayerStorage, 'getItem' | 'setItem'>;

export interface SharedStoreOptions {
  readonly key: StorageKey;
  /** The storage, looked up at each use: where it is blocked (this throws, or answers none) the value lasts the visit. */
  readonly storage: () => SharedStorage | undefined;
  /**
   * Makes the value in memory the one stored as `text`; `null` when the key is gone, its data cleared elsewhere. Answers
   * `false` for a text it cannot read, which leaves the value as it is.
   */
  readonly read: (text: string | null) => boolean | void;
  /** The value in memory as it is stored. */
  readonly write: () => string;
  /** Runs a save while no other tab runs one: {@link withPageLock} by default. */
  readonly exclusive?: ExclusiveRun;
}

/** Runs `action`, later or at once, while nobody else runs one under the same `name`. */
export type ExclusiveRun = (name: string, action: () => void) => Promise<void> | void;

/**
 * How long a tab keeps the lock after it wrote. Safari shows a tab what another one wrote only some milliseconds later,
 * lock or no lock: without this wait, the next tab in turn still reads the value from before.
 */
const WRITE_VISIBLE_MS = 100;

/** How long a save waits for its turn. A tab the system stopped in the background may keep the lock until it wakes. */
const TURN_WAIT_MS = 2_000;

/**
 * Runs `action` while no other tab of this origin runs one under `name`; at once where the browser has no Web Locks.
 * Rejects without running it when the turn does not come.
 */
export const withPageLock: ExclusiveRun = (name, action) => {
  const locks = globalThis.navigator?.locks;
  if (typeof locks?.request !== 'function') return action();
  const wait = new AbortController();
  const timer = setTimeout(() => wait.abort(), TURN_WAIT_MS);
  return locks.request(name, { signal: wait.signal }, async () => {
    clearTimeout(timer);
    action();
    await new Promise<void>((resolve) => setTimeout(resolve, WRITE_VISIBLE_MS));
  });
};

/** The stores with something left to write. */
const unwritten = new Set<SharedStore>();

/** Writes what still waits for its turn, in every store: for a page about to go, which may not live to get one. */
export function flushSharedStores(): void {
  for (const store of unwritten) store.flush();
}

/** Flushes the stores as `page` is put away or hidden: a mobile browser may discard a hidden page without a pagehide. */
export function flushSharedStoresOnLeave(page: Pick<Window, 'addEventListener' | 'document'>): void {
  page.addEventListener('pagehide', flushSharedStores);
  page.document.addEventListener('visibilitychange', () => {
    if (page.document.visibilityState === 'hidden') flushSharedStores();
  });
}

/** Keeps a value in step with its storage key. The value itself stays with the owner, which `read` and `write` reach. */
export class SharedStore {
  private readonly options: SharedStoreOptions;
  /** The stored text the value in memory was last read from or written as; `undefined` while storage is blocked. */
  private seen: string | null | undefined;
  /** Whether {@link seen} is a newer player's document, which the value in memory is neither read from nor written over. */
  private newer = false;
  /** The changes made since the value was last written, made again when another tab's value takes its place. */
  private unsaved: (() => unknown)[] = [];
  /** Whether a save waits for its turn. It writes every change made until then. */
  private waiting = false;
  /** What {@link whenSaved} runs after the save that waits. */
  private afterSave: (() => void)[] = [];

  public constructor(options: SharedStoreOptions) {
    this.options = options;
    this.see(this.storedText());
    if (typeof this.seen === 'string' && !this.newer) options.read(this.seen);
  }

  /** Takes over what another tab stored since this one last read or wrote the value, with the unsaved changes on top. */
  public refresh(): void {
    const text = this.storedText();
    if (text === undefined || this.seen === undefined || text === this.seen) return;
    this.see(text);
    // A value left as it is has the unsaved changes already.
    if (!this.newer && this.options.read(text) !== false) for (const change of this.unsaved) change();
  }

  /** Makes a change to the value as it is stored now, for {@link save} to write. It may run again, so it takes no clock. */
  public change<T>(change: () => T): T {
    this.refresh();
    // Without storage to read there is no other tab's value to make the change on again.
    if (this.seen !== undefined) {
      this.unsaved.push(change);
      unwritten.add(this);
    }
    return change();
  }

  /** Writes the value, once no other tab is writing it. Blocked or full storage keeps it for this visit. */
  public save(): void {
    if (this.waiting) return;
    this.waiting = true;
    const write = (): void => {
      this.waiting = false;
      this.writeValue();
    };
    const { key, exclusive = withPageLock } = this.options;
    // A turn that is refused (a page being put away) or does not come must not keep the value from being written.
    exclusive(key, write)?.catch(() => {
      if (this.waiting) write();
    });
  }

  /**
   * Runs `action` once the save that waits has had its turn, before the next tab gets one; at once when none waits. It
   * runs as well when storage refused the value.
   */
  public whenSaved(action: () => void): void {
    if (!this.waiting) return action();
    this.afterSave.push(action);
    unwritten.add(this);
  }

  /** Writes the changes that still wait, without a turn ({@link flushSharedStores}). */
  public flush(): void {
    if (this.unsaved.length > 0 || this.afterSave.length > 0) this.writeValue();
  }

  private writeValue(): void {
    this.storeValue();
    if (this.unsaved.length === 0) unwritten.delete(this);
    for (const action of this.afterSave.splice(0)) action();
  }

  private storeValue(): void {
    this.refresh();
    if (this.newer) return;
    try {
      const storage = this.options.storage();
      if (storage === undefined) return;
      const text = this.options.write();
      storage.setItem(this.options.key, text);
      this.seen = text;
      this.unsaved = [];
    } catch {
      // The changes stay unsaved, and are written with the next one.
    }
  }

  private see(text: string | null | undefined): void {
    this.seen = text;
    const document = registeredKey(this.options.key)?.document;
    this.newer = typeof document === 'object' && isFromNewerPlayer(text, document);
  }

  private storedText(): string | null | undefined {
    try {
      return this.options.storage()?.getItem(this.options.key);
    } catch {
      return undefined;
    }
  }
}

export interface SharedMapOptions<V> extends Pick<SharedStoreOptions, 'key' | 'storage' | 'exclusive'> {
  /** The entries stored as `text`; none for a text it cannot read, or `null`. */
  readonly parse: (text: string | null) => Map<string, V>;
  readonly serialize: (entries: ReadonlyMap<string, V>) => string;
}

/** What the player chose for each of many things (a skin, a chart), in one storage key: every tab keeps the others'. */
export class SharedMap<V> {
  private entries = new Map<string, V>();
  private readonly store: SharedStore;

  public constructor({ parse, serialize, ...options }: SharedMapOptions<V>) {
    this.store = new SharedStore({
      ...options,
      read: (text) => {
        this.entries = parse(text);
      },
      write: () => serialize(this.entries),
    });
  }

  /** The entry of `key`, as this page last read it: cheap enough to ask for every row of a list. */
  public get(key: string): V | undefined {
    return this.entries.get(key);
  }

  /** The entries as they are stored now. */
  public get current(): ReadonlyMap<string, V> {
    this.store.refresh();
    return this.entries;
  }

  /** Makes `edit` to the entries as they are stored now, and stores them. */
  public change(edit: (entries: Map<string, V>) => void): void {
    this.store.change(() => edit(this.entries));
    this.store.save();
  }
}
