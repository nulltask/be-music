// A list read from a service a page at a time, as the select screen's folders of the Registry's offer and of the
// Scoreboard's lists are: the next page as the cursor nears the end of those read (`browseWantsMore`).

/** A page of a list, and the cursor of the next one (`undefined` after the last). */
export interface ListPage<T> {
  items: T[];
  snapshotId?: string;
  nextCursor?: string;
}

/** Each provider binds one directory and its ordering. A continuation belongs to that directory only. */
export interface DirectoryQuery {
  readonly cursor?: string;
  readonly snapshotId?: string;
}

export interface DirectoryProvider<Page> {
  list(query: DirectoryQuery, signal: AbortSignal): Promise<Page>;
}

/** How long a page that could not be read waits before it is asked for again. */
export const LIST_RETRY_MS = 5000;

/** The service no longer knows a page's cursor, since the list changed: it is read again from its first page. */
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
  /** Whether the service names a page read before as the next one: the list can only be replaced. */
  public stale = false;
  /** The next page's cursor; `null` after the last page. */
  private next: string | null | undefined;
  private retryAt = 0;
  private snapshotId: string | undefined;
  /** The keys of the rows read since the list was last started over. */
  private readonly listed = new Set<string>();
  private readonly cursors = new Set<string>();
  /**
   * The end of {@link items}: the rows listed before the list was started over that were not read again yet. They stay,
   * so the player keeps the place, until a page takes theirs.
   */
  private former: readonly T[] = [];
  /** How often in a row the list was started over without getting past the rows it had, and how many those were. */
  private restarts = 0;
  private reached = 0;

  public get unstarted(): boolean {
    return this.next === undefined && !this.failed;
  }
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

  /** Return metadata only for a page accepted into this list. Older providers can omit the snapshot throughout. */
  public async readDirectory<Page extends ListPage<T>>(
    provider: DirectoryProvider<Page>,
    deps: PagedListDeps,
    signal: AbortSignal,
  ): Promise<Page | undefined> {
    return this.read(
      async (cursor) => {
        const page = await provider.list(
          {
            ...(cursor === undefined ? {} : { cursor }),
            ...(this.snapshotId === undefined ? {} : { snapshotId: this.snapshotId }),
          },
          signal,
        );
        if (cursor !== undefined && page.snapshotId !== this.snapshotId)
          throw new StaleCursorError('The directory snapshot changed');
        return page;
      },
      deps,
      signal,
    );
  }

  /** Reads the next page through `read`; a page that fails is asked for again after {@link LIST_RETRY_MS}. */
  public async read<Page extends ListPage<T>>(
    read: (cursor: string | undefined) => Promise<Page>,
    deps: PagedListDeps,
    signal?: AbortSignal,
  ): Promise<Page | undefined> {
    if (signal?.aborted) return;
    const cancel = () => {
      this.loading = false;
    };
    signal?.addEventListener('abort', cancel, { once: true });
    this.loading = true;
    try {
      const page = await read(this.next ?? undefined);
      if (signal?.aborted) return;
      if (page.nextCursor !== undefined && this.cursors.has(page.nextCursor)) {
        this.stale = true;
        throw new Error('The service repeated a page cursor');
      }
      const additions = new Map<string, T>();
      for (const item of page.items) {
        const key = this.keyOf(item);
        if (!this.listed.has(key) && !additions.has(key)) additions.set(key, item);
      }
      if (page.nextCursor !== undefined) this.cursors.add(page.nextCursor);
      for (const key of additions.keys()) this.listed.add(key);
      const { former } = this;
      const walked = former.length === 0 ? this.items : this.items.slice(0, -former.length);
      if (former.length > 0) this.former = page.nextCursor === undefined ? [] : this.formerAfter(page.items);
      this.items = [...walked, ...additions.values(), ...this.former];
      this.snapshotId = page.snapshotId;
      this.next = page.nextCursor ?? null;
      this.failed = false;
      return page;
    } catch (error) {
      if (signal?.aborted) return;
      deps.warn(`${this.name} could not be read`, error);
      if (error instanceof StaleCursorError && this.next !== undefined) {
        this.retryAt = deps.now() + this.startOver();
        return;
      }
      this.failed = true;
      const wait = error instanceof RetryLaterError ? Math.max(error.retryAfterMs, LIST_RETRY_MS) : LIST_RETRY_MS;
      this.retryAt = deps.now() + wait;
    } finally {
      signal?.removeEventListener('abort', cancel);
      if (!signal?.aborted) this.loading = false;
    }
  }

  /** Has the next read ask for the first page, and answers how long it waits: longer each time it gets no further. */
  private startOver(): number {
    const further = this.items.length - this.former.length > this.reached;
    this.restarts = further ? 1 : this.restarts + 1;
    this.reached = this.items.length;
    this.former = this.items;
    this.next = undefined;
    this.snapshotId = undefined;
    this.listed.clear();
    this.cursors.clear();
    return this.restarts === 1 ? 0 : LIST_RETRY_MS * 2 ** (this.restarts - 2);
  }

  /** The former rows that follow those of `page`. A list keeps its order, so one before them that they lack has gone. */
  private formerAfter(page: readonly T[]): T[] {
    const positions = new Map(this.former.map((item, index) => [this.keyOf(item), index]));
    let last = -1;
    for (const item of page) last = positions.get(this.keyOf(item)) ?? last;
    return this.former.slice(last + 1).filter((item) => !this.listed.has(this.keyOf(item)));
  }
}
