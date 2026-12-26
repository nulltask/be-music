// A value held in memory and kept in one storage key, which every open tab of the player writes. A tab that wrote back
// what it read when it opened would undo what the others kept since, so the stored value is the one that counts: before
// each change it is read again when another tab wrote it, and the change is made on top of it.

/** The part of `localStorage` a {@link SharedStore} uses. */
export type SharedStorage = Pick<Storage, 'getItem' | 'setItem'>;

export interface SharedStoreOptions {
  readonly key: string;
  /** The storage, looked up at each use: where it is blocked (this throws, or answers none) the value lasts the visit. */
  readonly storage: () => SharedStorage | undefined;
  /** Makes the value in memory the one stored as `text`; `null` when the key is gone, its data cleared elsewhere. */
  readonly read: (text: string | null) => void;
  /** The value in memory as it is stored. */
  readonly write: () => string;
}

/** Keeps a value in step with its storage key. The value itself stays with the owner, which `read` and `write` reach. */
export class SharedStore {
  private readonly options: SharedStoreOptions;
  /** The stored text the value in memory was last read from or written as; `undefined` while storage is blocked. */
  private seen: string | null | undefined;
  /** The changes made since the value was last written, made again when another tab's value takes its place. */
  private unsaved: (() => unknown)[] = [];

  public constructor(options: SharedStoreOptions) {
    this.options = options;
    this.seen = this.storedText();
    if (typeof this.seen === 'string') options.read(this.seen);
  }

  /** Takes over what another tab stored since this one last read or wrote the value, with the unsaved changes on top. */
  public refresh(): void {
    const text = this.storedText();
    if (text === undefined || this.seen === undefined || text === this.seen) return;
    this.seen = text;
    this.options.read(text);
    for (const change of this.unsaved) change();
  }

  /** Makes a change to the value as it is stored now, for {@link save} to write. It may run again, so it takes no clock. */
  public change<T>(change: () => T): T {
    this.refresh();
    // Without storage to read there is no other tab's value to make the change on again.
    if (this.seen !== undefined) this.unsaved.push(change);
    return change();
  }

  /** Writes the value. Blocked or full storage keeps it for this visit. */
  public save(): void {
    this.refresh();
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

  private storedText(): string | null | undefined {
    try {
      return this.options.storage()?.getItem(this.options.key);
    } catch {
      return undefined;
    }
  }
}
