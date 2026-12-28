/**
 * What a play has gathered so far, oldest first: a list that grows at its end. An array is one, and so is the list a
 * play state keeps, which shares its storage with the states before it ({@link appendPlayHistory}).
 */
export interface PlayHistory<T> extends Iterable<T> {
  readonly length: number;
  /** The entry at `index`, counted from the end when negative; `undefined` outside the list. */
  at(index: number): T | undefined;
  /** The entries from `start` on, as a new array. */
  slice(start?: number): T[];
}

/**
 * The first `length` entries of storage that a longer list may share. Entries are only ever added after them, so what
 * this list holds never changes.
 */
class SharedPlayHistory<T> implements PlayHistory<T> {
  public readonly length: number;
  private readonly entries: T[];

  public constructor(entries: T[], length: number) {
    this.entries = entries;
    this.length = length;
  }

  public at(index: number): T | undefined {
    const position = index < 0 ? index + this.length : index;
    return position < this.length ? this.entries[position] : undefined;
  }

  public slice(start = 0): T[] {
    return this.entries.slice(start < 0 ? Math.max(0, start + this.length) : start, this.length);
  }

  public [Symbol.iterator](): IterableIterator<T> {
    return this.slice()[Symbol.iterator]();
  }

  public append(entry: T): SharedPlayHistory<T> {
    // Another list already goes on from here: this one goes on in storage of its own.
    const entries = this.entries.length === this.length ? this.entries : this.slice();
    entries.push(entry);
    return new SharedPlayHistory(entries, entries.length);
  }
}

/**
 * `history` with `entry` after its last one, as a new list; `history` stays as it was. Adding to the list this returned
 * copies nothing, so a play of n judgments gathers them in O(n) steps rather than copying all of them at each one.
 */
export function appendPlayHistory<T>(history: PlayHistory<T>, entry: T): PlayHistory<T> {
  const shared = history instanceof SharedPlayHistory ? (history as SharedPlayHistory<T>) : undefined;
  return (shared ?? new SharedPlayHistory(history.slice(), history.length)).append(entry);
}

const ARRAYS = new WeakMap<PlayHistory<unknown>, readonly unknown[]>();

/** `history` as an array, for readers that take one: the same array for the same list. */
export function playHistoryArray<T>(history: PlayHistory<T>): readonly T[] {
  if (Array.isArray(history)) return history as readonly T[];
  let array = ARRAYS.get(history) as readonly T[] | undefined;
  if (array === undefined) {
    array = history.slice();
    ARRAYS.set(history, array);
  }
  return array;
}
