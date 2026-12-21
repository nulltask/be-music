// A list read from a service a page at a time, as the select screen's folders of the Registry's offer and of the
// Scoreboard's lists are: the next page as the cursor nears the end of those read (`browseWantsMore`).

/** A page of a list, and the cursor of the next one (`undefined` after the last). */
export interface ListPage<T> {
  items: T[];
  nextCursor?: string;
}

/** How long a page that could not be read waits before it is asked for again. */
export const LIST_RETRY_MS = 5000;

export class StaleCursorError extends Error {}

/** A service that asked to be left alone for a while (HTTP 429): the list waits that long before its next read. */
export class RetryLaterError extends Error {
  public readonly retryAfterMs: number;

  public constructor(retryAfterMs: number) {
    super(`The service asked to wait ${retryAfterMs} ms`);
    this.retryAfterMs = retryAfterMs;
  }
}

/** What the list says where it is read from: a clock, and somewhere to report a page that could not be read. */
export interface PagedListDeps {
  readonly now: () => number;
  readonly warn: (message: string, error: unknown) => void;
}

/** A list read a page at a time: what it lists so far, and whether more of it can be read now. */
export class PagedList<T> {
  public items: readonly T[] = [];
  public loading: boolean;
  /** Whether the last page asked for could not be read. */
  public failed = false;
  public stale = false;
  /** The next page's cursor; `null` after the last page. */
  private next: string | null | undefined;
  private retryAt = 0;
  private readonly name: string;
  private readonly keyOf: (item: T) => string;

  /** `name` says, in a warning, what could not be read. */
  public constructor(name: string, loading: boolean, keyOf: (item: T) => string) {
    this.name = name;
    this.loading = loading;
    this.keyOf = keyOf;
  }

  /** Whether more follows what was read: the list can be read further, now or after a failed read's wait. */
  public get hasMore(): boolean {
    return !this.stale && !this.loading && this.next !== null && this.items.length > 0;
  }

  /** Whether every page was read. */
  public get complete(): boolean {
    return this.next === null;
  }

  public canRead(now: number): boolean {
    return !this.stale && !this.loading && this.next !== null && now >= this.retryAt;
  }

  /** Reads the next page through `read`; a page that fails is asked for again after {@link LIST_RETRY_MS}. */
  public async read(read: (cursor: string | undefined) => Promise<ListPage<T>>, deps: PagedListDeps): Promise<void> {
    this.loading = true;
    try {
      const page = await read(this.next ?? undefined);
      // An item added while the pages were read may come again on the next page: it is listed once.
      const listed = new Set(this.items.map(this.keyOf));
      this.items = [...this.items, ...page.items.filter((item) => !listed.has(this.keyOf(item)))];
      this.next = page.nextCursor ?? null;
      this.failed = false;
    } catch (error) {
      deps.warn(`${this.name} could not be read`, error);
      this.failed = true;
      this.stale = error instanceof StaleCursorError;
      const wait = error instanceof RetryLaterError ? Math.max(error.retryAfterMs, LIST_RETRY_MS) : LIST_RETRY_MS;
      this.retryAt = deps.now() + wait;
    } finally {
      this.loading = false;
    }
  }
}
