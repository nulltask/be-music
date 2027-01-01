import { DEFAULT_BEMUSE_SERVER_URLS, FORMER_DEFAULT_BEMUSE_SERVER_URLS } from './bemuse-server.ts';
import { FORMER_DEFAULT_COURSE_TABLE_URLS, removedDefaultCourseTableURLs } from './course-table-import.ts';
import { sourcesOfUnknownKind, type ExternalSource } from './services/external-sources.ts';
import { mergeFavoriteEdits, unknownFavorites } from './services/favorites-storage.ts';
import {
  LOCAL_OWNER,
  OPTION_SETTINGS_STORAGE_KEY,
  storageKey,
  currentLibraryOwner,
  UNVERIFIED_OWNER,
} from './services/library-owner.ts';
// Local edits are synchronous. Remote operations run in order. A reset takes the options out of the document, here and on
// the server, and leaves a marker in this browser until the server has it, so a request that fails or comes late cannot
// bring them back.
import {
  checkLibraryLists,
  optionSettingsAreNewer,
  parseOptionSettingsDocument,
  readStoredOptionSettings,
  resetStoredOptions,
  writeOptionSettings,
  type OptionSettings,
  type OptionSettingsDocument,
  type RawOptionSettings,
} from './option-settings.ts';
import {
  hasOptionEdits,
  mergeEntries,
  mergeOptionEdits,
  withoutLists,
  withoutOptions,
  type LibraryList,
} from './option-settings-merge.ts';
import type { PlayerStorage } from './player-storage.ts';
import { sendWithSession } from './session-renewal.ts';
import { flushSharedStores } from './shared-store.ts';

export const PLAYER_SETTINGS_PATH = '/api/player-settings';
export const RESET_PENDING_KEY = 'be-music.settings-reset-pending';
const BASE_KEY = 'be-music.settings-acknowledged';
const emptyFavorites = { music: [], charts: [] };
/** How long a request that carries next to nothing may take. A document has {@link requestTimeout}. */
const REQUEST_TIMEOUT_MS = 2500;
/** The slowest connection a document is given the time for, in bytes per millisecond: 256 kbps. */
const SLOWEST_TRANSFER = 32;
/** How long a page's start waits for {@link OptionSettingsSync.reconcile}: two reads and two writes. */
const START_WAIT_MS = 4 * REQUEST_TIMEOUT_MS;
/** A browser fails a `keepalive` request at once when the bodies of those in flight come to more than this. */
const KEEPALIVE_MAX_BYTES = 64 * 1024;

const bytesOf = (text: string): number => new TextEncoder().encode(text).byteLength;

/** Time enough for a document of `bytes` to get through. */
const requestTimeout = (bytes: number): AbortSignal =>
  AbortSignal.timeout(REQUEST_TIMEOUT_MS + Math.ceil(bytes / SLOWEST_TRANSFER));

function defaultStorage(): PlayerStorage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

function sameDocument(left: OptionSettingsDocument | undefined, right: OptionSettingsDocument | undefined): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/** The lists of a document as this version reads them. */
type Lists = Pick<Partial<OptionSettings>, LibraryList>;

function sources(settings: Lists, fallback?: Lists) {
  const tables = settings.courseTableURLs ?? fallback?.courseTableURLs;
  const removed =
    settings.removedDefaultCourseTableURLs ?? (settings.courseTableURLs ? [] : fallback?.removedDefaultCourseTableURLs);
  return {
    folderOnlySourceURLs: settings.folderOnlySourceURLs ?? fallback?.folderOnlySourceURLs ?? [],
    externalSources: settings.externalSources ?? fallback?.externalSources ?? [],
    bemuseServerURLs: settings.bemuseServerURLs ?? fallback?.bemuseServerURLs ?? [...DEFAULT_BEMUSE_SERVER_URLS],
    courseTableURLs: (tables ?? []).filter((url) => !removed?.includes(url)),
  };
}

// Keep remote order and replay only local edits since the acknowledged revision.
function mergeURLs<T extends string | { url: string }>(base: T[], local: T[], remote: T[]): T[] {
  const key = (item: T) => (typeof item === 'string' ? item : item.url);
  const before = new Map(base.map((item) => [key(item), item]));
  const current = new Set(local.map(key));
  const merged = new Map(remote.map((item) => [key(item), item]));
  for (const url of before.keys()) if (!current.has(url)) merged.delete(url);
  for (const item of local) {
    const url = key(item);
    if (!before.has(url) || (merged.has(url) && JSON.stringify(before.get(url)) !== JSON.stringify(item)))
      merged.set(url, item);
  }
  return [...merged.values()];
}

function mergeSourceEdits(stored: Record<'base' | 'local' | 'remote', RawOptionSettings>): Lists {
  const [base, local, remote] = [stored.base, stored.local, stored.remote].map(checkLibraryLists) as [
    Lists,
    Lists,
    Lists,
  ];
  const from = sources(base);
  const here = sources(local, base);
  const there = sources(remote, base);
  // A newer version's kinds of source, which it lists here and on the other device.
  const unread = mergeURLs(
    sourcesOfUnknownKind(stored.base.externalSources),
    sourcesOfUnknownKind(stored.local.externalSources),
    sourcesOfUnknownKind(stored.remote.externalSources),
  ) as ExternalSource[];
  const edits: Lists = {};
  if (local.externalSources || remote.externalSources || from.externalSources.length)
    edits.externalSources = [
      ...mergeURLs(from.externalSources, here.externalSources, there.externalSources),
      ...unread,
    ];
  if (base.bemuseServerURLs || local.bemuseServerURLs || remote.bemuseServerURLs)
    edits.bemuseServerURLs = mergeURLs(from.bemuseServerURLs, here.bemuseServerURLs, there.bemuseServerURLs);
  if ([base, local, remote].some((settings) => settings.courseTableURLs || settings.removedDefaultCourseTableURLs)) {
    edits.courseTableURLs = mergeURLs(from.courseTableURLs, here.courseTableURLs, there.courseTableURLs);
    edits.removedDefaultCourseTableURLs = removedDefaultCourseTableURLs(edits.courseTableURLs);
  }
  if (base.folderOnlySourceURLs || local.folderOnlySourceURLs || remote.folderOnlySourceURLs) {
    const active = new Set([
      ...(edits.bemuseServerURLs ?? there.bemuseServerURLs),
      ...(edits.externalSources ?? there.externalSources).map((source) => source.url),
    ]);
    edits.folderOnlySourceURLs = mergeURLs(
      from.folderOnlySourceURLs,
      here.folderOnlySourceURLs,
      there.folderOnlySourceURLs,
    ).filter((url) => active.has(url));
  }
  return edits;
}

/** `account`, then those of `guest` that neither it nor `known` has. */
function withNew<T extends string | { url: string }>(
  account: readonly T[],
  guest: readonly T[],
  known: readonly string[] = [],
): T[] {
  const key = (item: T) => (typeof item === 'string' ? item : item.url);
  const taken = new Set([...known, ...account.map(key)]);
  return [...account, ...guest.filter((item) => !taken.has(key(item)))];
}

/**
 * The lists to store for an account that Accounts has merged a guest into: its own, with what the guest added. A
 * default table or server, or a former one, that the account lacks does not join it: the guest may have started with it
 * rather than chosen it. Lists the guest adds nothing to are left out.
 */
function listsWithGuest(account: RawOptionSettings, guest: RawOptionSettings): RawOptionSettings {
  const [own, theirs] = [sources(checkLibraryLists(account)), sources(checkLibraryLists(guest))];
  const lists: RawOptionSettings = {};
  // As they are stored, with the kinds of source this version cannot read.
  const listed = [account, guest].map(({ externalSources }) => [
    ...(checkLibraryLists({ externalSources }).externalSources ?? []),
    ...(sourcesOfUnknownKind(externalSources) as ExternalSource[]),
  ]);
  const externalSources = withNew(listed[0]!, listed[1]!);
  if (externalSources.length > listed[0]!.length) lists.externalSources = externalSources;
  const bemuseServerURLs = withNew(own.bemuseServerURLs, theirs.bemuseServerURLs, [
    ...DEFAULT_BEMUSE_SERVER_URLS,
    ...FORMER_DEFAULT_BEMUSE_SERVER_URLS,
  ]);
  if (bemuseServerURLs.length > own.bemuseServerURLs.length) lists.bemuseServerURLs = bemuseServerURLs;
  const courseTableURLs = withNew(own.courseTableURLs, theirs.courseTableURLs, FORMER_DEFAULT_COURSE_TABLE_URLS);
  if (courseTableURLs.length > own.courseTableURLs.length) {
    lists.courseTableURLs = courseTableURLs;
    lists.removedDefaultCourseTableURLs = removedDefaultCourseTableURLs(courseTableURLs);
  }
  // Whether a source stays out of the everyday library is a choice about it, which only comes along with it.
  const known = new Set([...own.bemuseServerURLs, ...listed[0]!.map(({ url }) => url)]);
  const added = [...bemuseServerURLs, ...externalSources.map(({ url }) => url)].filter((url) => !known.has(url));
  const folderOnly = theirs.folderOnlySourceURLs.filter((url) => added.includes(url));
  if (folderOnly.length > 0) lists.folderOnlySourceURLs = withNew(own.folderOnlySourceURLs, folderOnly);
  const [marks, more] = [account, guest].map(({ favorites }) => ({
    ...emptyFavorites,
    ...checkLibraryLists({ favorites }).favorites,
  }));
  const union = mergeFavoriteEdits(emptyFavorites, more!, marks!);
  const [unread, unreadMore] = [unknownFavorites(account.favorites), unknownFavorites(guest.favorites)];
  if (
    (['music', 'charts', 'courses'] as const).some(
      (kind) => (union[kind] ?? []).length > (marks![kind] ?? []).length,
    ) ||
    Object.keys(unreadMore).some((kind) => !Object.hasOwn(unread, kind))
  )
    lists.favorites = { ...unreadMore, ...unread, ...union };
  return lists;
}

/** The account's document as the server last acknowledged it. What this browser holds differently was changed on it since. */
interface Checkpoint {
  readonly document: OptionSettingsDocument;
  /** Whether it holds every setting. Older versions kept only the favourites and the library's lists. */
  readonly complete: boolean;
}

/**
 * The settings to store when this browser and another device both changed the document since `base`: `remote`, with what
 * `local` changed. Each option and each entry of a list counts on its own, and of two changes to the same option this
 * one stands, since it reaches the server last.
 */
function mergeDeviceEdits(
  base: Checkpoint | undefined,
  local: OptionSettingsDocument,
  remote: OptionSettingsDocument,
): RawOptionSettings {
  const from = base?.document.settings ?? {};
  // Without a checkpoint of the options, nothing tells which side changed one: the newer document decides those it has.
  const options = base?.complete
    ? mergeOptionEdits(remote.settings, from, local.settings)
    : remote.updatedAt >= local.updatedAt
      ? { ...local.settings, ...remote.settings }
      : { ...remote.settings, ...local.settings };
  const [before, here, there] = [from, local.settings, remote.settings].map(
    (settings) => checkLibraryLists(settings).favorites,
  );
  return {
    ...options,
    ...(base?.complete || from.externalSources
      ? mergeSourceEdits({ base: from, local: local.settings, remote: remote.settings })
      : {}),
    favorites: {
      ...mergeEntries(
        unknownFavorites(remote.settings.favorites),
        unknownFavorites(from.favorites),
        unknownFavorites(local.settings.favorites),
      ),
      ...mergeFavoriteEdits(before ?? emptyFavorites, here ?? before ?? emptyFavorites, there ?? emptyFavorites),
    },
  };
}

/**
 * What `local` keeps when the server's document turns out to be deleted. Versions before this one did that to reset the
 * options, and took the lists with them, which was not asked for: those stay, with the options changed here since `base`.
 */
function keptThroughDeletion(base: Checkpoint | undefined, local: OptionSettingsDocument): RawOptionSettings {
  const kept = withoutOptions(local.settings);
  return base?.complete ? mergeOptionEdits(kept, base.document.settings, local.settings) : kept;
}

/** One owner for immediate browser persistence and ordered, debounced remote publication. */
export class OptionSettingsSync {
  private readonly storage: PlayerStorage | undefined;
  private readonly doFetch: typeof fetch;
  private readonly now: () => number;
  private clock = 0;
  private generation = 0;
  private resetting = false;
  private pending: { fallback?: OptionSettingsDocument } | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private queue: Promise<void> = Promise.resolve();
  /** The page's settings at its last save, or as it opened. What it has different now was changed on it since. */
  private saved: RawOptionSettings | undefined;
  /** Whether this page has seen a stored document. One that is gone since then was reset in another tab. */
  private documentSeen = false;
  private refusedForSize = false;
  /** Whether the account had a document, here or on the server, when the page opened; unknown until the server says. */
  private hadDocument: boolean | undefined;

  public constructor(options: { storage?: PlayerStorage; fetch?: typeof fetch; now?: () => number } = {}) {
    this.storage = options.storage ?? defaultStorage();
    this.doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.now = options.now ?? Date.now;
  }

  /** Takes the settings the page starts with, before anything on it changes one: {@link save} writes what differs. */
  public open(document: OptionSettingsDocument): void {
    this.saved = document.settings;
    this.documentSeen = this.local() !== undefined;
  }

  /**
   * Stores what was changed on this page since its last save, over the document as it is stored now, so what another tab
   * changed stays and what it reset does not come back. The first document this browser gets holds all of `document`.
   * Persists immediately, even when the page closes before the remote debounce expires. Beside a newer player's document
   * the changes last the visit.
   */
  public save(document: OptionSettingsDocument): void {
    if (this.resetting || optionSettingsAreNewer(this.storage)) return;
    const stored = this.local();
    this.checkpointBeforeEdit(stored);
    const settings =
      this.saved && (stored || this.documentSeen)
        ? mergeOptionEdits(stored?.settings ?? {}, this.saved, document.settings)
        : document.settings;
    const saved = { ...document, settings, updatedAt: this.nextTimestamp(document.updatedAt) };
    writeOptionSettings(saved, this.storage);
    // Full or blocked storage kept nothing: the changes stay unsaved, and are written with the next one.
    if (this.local()?.updatedAt === saved.updatedAt) {
      this.saved = document.settings;
      this.documentSeen = true;
    }
    if (currentLibraryOwner() === LOCAL_OWNER) return;
    // Only keep a fallback when browser storage was unavailable. A persisted
    // document that disappears before publication may have been reset in another tab.
    this.pending = this.local() ? {} : { fallback: saved };
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), 300);
  }

  /** Publishes the latest pending edit, after earlier requests. Safe to call when the page is hidden. */
  public flush(): Promise<void> {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    const pending = this.pending;
    this.pending = undefined;
    const generation = this.generation;
    if (pending)
      void this.enqueue(async () => {
        if (generation !== this.generation || this.resetting) return;
        // It takes the edits made since along.
        if (this.resetPending()) return this.carryReset();
        const outgoing = this.local() ?? pending.fallback;
        if (outgoing) await this.publish(outgoing);
      });
    return this.queue;
  }

  /**
   * Reconciles before constructing the UI. A request never overwrites an edit made while it was in flight. The page does
   * not wait for more than {@link START_WAIT_MS}: what a large document still has to send or fetch then comes in behind
   * it, as another tab's changes do.
   */
  public async reconcile(): Promise<void> {
    if (currentLibraryOwner() === UNVERIFIED_OWNER || currentLibraryOwner() === LOCAL_OWNER) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, START_WAIT_MS);
    });
    await Promise.race([this.exchange(), waited]);
    clearTimeout(timer);
  }

  /** Takes over the server's document, or sends this browser's when that one is newer or holds edits. */
  private exchange(): Promise<void> {
    return this.enqueue(async () => {
      if (this.resetting || optionSettingsAreNewer(this.storage)) return;
      if (this.resetPending()) return this.carryReset();
      const local = this.local();
      const generation = this.generation;
      const stored = this.ownDocument() !== undefined;
      if (stored) this.hadDocument = true;
      const answer = await this.read();
      if (answer) this.hadDocument = stored || answer.document !== undefined;
      // Offline: the immediate local copy remains authoritative for this visit.
      if (!answer) return;
      const remote = answer.document;
      if (generation !== this.generation || this.resetting || !sameDocument(this.local(), local)) return;
      const base = this.base()?.document;
      const newer = remote !== undefined && (!local || remote.updatedAt > local.updatedAt);
      if (remote?.deleted && (base ? remote.updatedAt !== base.updatedAt : newer)) {
        this.apply(remote);
        const kept = this.local();
        if (kept) await this.publish(kept);
      } else if (remote && local && !remote.deleted && this.editsPending) {
        await this.publish(local);
      } else if (remote && newer) this.apply(remote);
      else if (local && (!remote || local.updatedAt > remote.updatedAt)) {
        await this.publish(local);
      } else if (remote) this.acknowledge(remote);
    });
  }

  /**
   * Adds to the account's document what the guests merged into it had in theirs, once {@link reconcile} has asked for the
   * account's: their lists join its own, and their options are used where it had no document. Answers whether this
   * browser holds the result, and whether the server does: until then the guests' own copies are needed.
   */
  public async takeOverGuests(guests: readonly OptionSettingsDocument[]): Promise<{ here: boolean; there: boolean }> {
    const taken = { here: false, there: false };
    await this.enqueue(async () => {
      if (this.resetting || optionSettingsAreNewer(this.storage) || this.hadDocument === undefined) return;
      const stored = this.ownDocument();
      const newest = guests.reduce<OptionSettingsDocument | undefined>(
        (best, guest) => (best && best.updatedAt >= guest.updatedAt ? best : guest),
        undefined,
      );
      const before = stored?.settings ?? {};
      let settings: RawOptionSettings =
        this.hadDocument || !newest ? before : { ...before, ...withoutLists(newest.settings) };
      this.hadDocument = true;
      for (const guest of guests) settings = { ...settings, ...listsWithGuest(settings, guest.settings) };
      if (JSON.stringify(settings) !== JSON.stringify(before)) {
        // The options are no edit: the account's win where another device stores them before this gets there.
        if (stored) this.checkpointBeforeEdit(stored);
        else this.acknowledge({ version: 0, updatedAt: 0, settings: withoutLists(settings) });
        const document = { version: 0, updatedAt: this.nextTimestamp(this.now()), settings } as const;
        writeOptionSettings(document, this.storage);
        if (this.ownDocument()?.updatedAt !== document.updatedAt) return;
        await this.publish(document);
      }
      taken.here = true;
      const own = this.ownDocument();
      taken.there = own === undefined || own.updatedAt === this.base()?.document.updatedAt;
    });
    return taken;
  }

  /**
   * Returns the options to their defaults, here at once and on the server after any request in flight, and invalidates
   * queued saves. The page takes no change after it: it is to be loaded again.
   */
  public async reset(): Promise<void> {
    // What still waits to be stored was changed before the reset: a list edit is kept with the document, which no save
    // reaches afterwards, and a pick for a skin goes with the others instead of coming back.
    flushSharedStores();
    const reset: OptionSettingsDocument = {
      version: 0,
      updatedAt: this.nextTimestamp(this.now()),
      settings: {},
      deleted: true,
    };
    this.generation++;
    this.resetting = true;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.pending = undefined;
    resetStoredOptions(reset.updatedAt, this.storage);
    if (currentLibraryOwner() === LOCAL_OWNER || optionSettingsAreNewer(this.storage)) return;
    try {
      this.storage?.setItem(storageKey(RESET_PENDING_KEY), JSON.stringify(reset));
    } catch {
      // Blocked storage cannot retain a retry marker, but still resets the current visit.
    }
    await this.enqueue(() => this.carryReset(reset));
  }

  private base(): Checkpoint | undefined {
    if (!currentLibraryOwner()?.startsWith('account-')) return undefined;
    try {
      const text = this.storage?.getItem(storageKey(BASE_KEY));
      const document = parseOptionSettingsDocument(text);
      return (
        document && {
          // A deleted document listed no sources, so those listed here still have to be sent.
          document: document.deleted ? { ...document, settings: { externalSources: [] } } : document,
          complete: (JSON.parse(text!) as { complete?: unknown }).complete === true,
        }
      );
    } catch {
      return undefined;
    }
  }

  private acknowledge(document: OptionSettingsDocument): void {
    if (!currentLibraryOwner()?.startsWith('account-') || optionSettingsAreNewer(this.storage)) return;
    try {
      this.storage?.setItem(
        storageKey(BASE_KEY),
        JSON.stringify({
          ...document,
          complete: true,
          settings: { ...document.settings, externalSources: document.settings.externalSources ?? [] },
        }),
      );
    } catch {
      /* Blocked storage cannot retain a checkpoint. */
    }
  }

  /** Makes sure the edit about to be stored can be told from what `stored`, the document it changes, already held. */
  private checkpointBeforeEdit(stored: OptionSettingsDocument | undefined): void {
    const base = this.base();
    if (stored) {
      // Nothing changed since an older version's checkpoint, so the document is what the server acknowledged.
      if (!base || (!base.complete && stored.updatedAt === base.document.updatedAt)) this.acknowledge(stored);
    } else if (!base || base.document.deleted) {
      // The first document holds every option. Those the page opened with are defaults, which must not win over what
      // another device chose.
      this.acknowledge({
        version: 0,
        updatedAt: base?.document.updatedAt ?? 0,
        settings: withoutLists(this.saved ?? {}),
      });
    }
  }

  public get favoritesPending(): boolean {
    if (!currentLibraryOwner()?.startsWith('account-')) return false;
    const favorites = (document: OptionSettingsDocument | undefined) =>
      JSON.stringify(checkLibraryLists(document?.settings ?? {}).favorites ?? emptyFavorites);
    return favorites(this.local()) !== favorites(this.base()?.document);
  }

  /** Whether this browser holds an edit of the account's settings that the server has not acknowledged. */
  private get editsPending(): boolean {
    const base = this.base();
    if (!base) return false;
    return (
      this.favoritesPending ||
      this.sourcesPending ||
      (base.complete && hasOptionEdits(base.document.settings, this.local()?.settings ?? {}))
    );
  }

  private readonly sourceListeners = new Set<(pending: boolean) => void>();

  /**
   * Whether the server refused the document because it is too large, so nothing this browser changes is synced until it
   * is smaller: unlike a request that failed, sending it again does not help, and the player is told.
   */
  public get tooLarge(): boolean {
    return this.refusedForSize;
  }

  /** Calls `listener` after each exchange with the server, with whether the library's sources still wait for one. */
  public onSourceSyncChange(listener: (pending: boolean) => void): () => void {
    this.sourceListeners.add(listener);
    return () => this.sourceListeners.delete(listener);
  }

  public get folderOnlySourceURLs(): readonly string[] {
    return checkLibraryLists(this.local()?.settings ?? {}).folderOnlySourceURLs ?? [];
  }

  public get sourcesPending(): boolean {
    const stored = { base: this.base()?.document.settings, local: this.local()?.settings };
    // Older checkpoints only tracked favorites.
    if (!stored.base?.externalSources || !stored.local) return false;
    const [base, local] = [checkLibraryLists(stored.base), checkLibraryLists(stored.local)];
    return JSON.stringify(sources(local, base)) !== JSON.stringify(sources(base));
  }

  /** Publishes the edits a request failed to, once the browser is online again. */
  public retryPendingEdits(): Promise<void> {
    if (this.pending) return this.flush();
    const reset = this.resetPending();
    if (reset && !this.resetting) {
      // Boot may also have been offline. Recheck inside the queue so repeated online
      // events cannot send the same reset again after it has been acknowledged.
      return this.enqueue(async () => {
        if (!this.resetting && sameDocument(this.resetPending(), reset)) await this.carryReset(reset);
      });
    }
    if (!this.resetting && this.editsPending) this.pending = {};
    return this.flush();
  }

  /** Sends a request for the page's owner. `init` is made for each try, whose time starts with it. */
  private send(
    init: () => Omit<RequestInit, 'headers'> & { readonly headers?: Record<string, string> },
  ): Promise<Response> {
    const owner = currentLibraryOwner();
    const send = () => {
      const { headers, ...rest } = init();
      return this.doFetch(PLAYER_SETTINGS_PATH, {
        credentials: 'same-origin',
        headers: { ...headers, ...(owner ? { 'be-music-library-owner': owner } : {}) },
        ...rest,
      });
    };
    return sendWithSession(send, { fetch: this.doFetch });
  }

  private local(): OptionSettingsDocument | undefined {
    return readStoredOptionSettings(this.storage);
  }

  /** The owner's document alone, without what {@link local} takes from earlier versions where there is none. */
  private ownDocument(): OptionSettingsDocument | undefined {
    try {
      return parseOptionSettingsDocument(this.storage?.getItem(storageKey(OPTION_SETTINGS_STORAGE_KEY)));
    } catch {
      return undefined;
    }
  }

  private resetPending(): OptionSettingsDocument | undefined {
    if (optionSettingsAreNewer(this.storage)) return undefined;
    try {
      const document = parseOptionSettingsDocument(this.storage?.getItem(storageKey(RESET_PENDING_KEY)));
      return document?.deleted ? document : undefined;
    } catch {
      return undefined;
    }
  }

  private nextTimestamp(now: number): number {
    this.clock = Math.max(
      now,
      this.clock + 1,
      (this.local()?.updatedAt ?? 0) + 1,
      (this.resetPending()?.updatedAt ?? 0) + 1,
    );
    return this.clock;
  }

  private enqueue(operation: () => Promise<void>): Promise<void> {
    this.queue = this.queue
      .then(operation)
      .finally(() => {
        if (!this.sourceListeners.size) return;
        const pending = this.sourcesPending;
        for (const listener of this.sourceListeners) listener(pending);
      })
      .catch(() => {
        /* A failed request must not block later local edits or reset. */
      });
    return this.queue;
  }

  private apply(document: OptionSettingsDocument): void {
    this.clock = Math.max(this.clock, document.updatedAt);
    const local = this.local();
    if (!document.deleted) writeOptionSettings(document, this.storage);
    else if (local) {
      const settings = keptThroughDeletion(this.base(), local);
      writeOptionSettings(
        { version: 0, updatedAt: this.nextTimestamp(document.updatedAt + 1), settings },
        this.storage,
      );
    }
    this.acknowledge(document);
  }

  /**
   * Takes the options out of the server's document as well, with what was changed here since the reset. The marker goes
   * once the server has it. The document there is read first: it may hold favourites and lists from other devices.
   */
  private async carryReset(reset = this.resetPending()): Promise<void> {
    // Another device can write in between; the second attempt finds what it wrote.
    for (let attempt = 0; reset && attempt < 2; attempt++) {
      const answer = await this.read();
      if (!answer || this.resetSuperseded(reset)) return;
      const remote = answer.document;
      const local = this.local();
      const outgoing: OptionSettingsDocument = {
        version: 0,
        updatedAt: this.nextTimestamp(reset.updatedAt),
        settings: this.settingsAfterReset(local, remote),
      };
      const stored = await this.request(outgoing, remote && { document: remote, complete: true }, false);
      if (this.resetSuperseded(reset)) return;
      if (stored?.updatedAt !== outgoing.updatedAt) continue;
      const current = this.local();
      if (!current || sameDocument(current, local)) this.apply(stored);
      else this.takeOver(local ?? { ...outgoing, settings: {} }, current, stored);
      try {
        this.storage?.removeItem(storageKey(RESET_PENDING_KEY));
      } catch {
        /* Retry again next visit if storage is blocked. */
      }
      return;
    }
  }

  /** Whether another tab reset the options again, which that tab carries. */
  private resetSuperseded(reset: OptionSettingsDocument): boolean {
    const pending = this.resetPending();
    return pending !== undefined && !sameDocument(pending, reset);
  }

  /** The server's document without its options, with the lists and the options as they were changed here. */
  private settingsAfterReset(
    local: OptionSettingsDocument | undefined,
    remote: OptionSettingsDocument | undefined,
  ): RawOptionSettings {
    if (!remote || remote.deleted) return local?.settings ?? {};
    const there = { ...remote, settings: withoutOptions(remote.settings) };
    if (!currentLibraryOwner()?.startsWith('account-')) return { ...there.settings, ...local?.settings };
    const base = this.base();
    return mergeDeviceEdits(
      // Without the options, so that one picked again after the reset counts as a change.
      base && { ...base, document: { ...base.document, settings: withoutOptions(base.document.settings) } },
      local ?? { version: 0, updatedAt: 0, settings: {} },
      there,
    );
  }

  private async publish(outgoing: OptionSettingsDocument): Promise<void> {
    const generation = this.generation;
    const base = this.base();
    const stored = await this.request(outgoing, base);
    if (!stored || generation !== this.generation || this.resetting) return;
    const current = this.local();
    if (sameDocument(current, outgoing)) {
      this.apply(stored);
      return;
    }
    if (
      !currentLibraryOwner()?.startsWith('account-') ||
      stored.deleted ||
      !current ||
      current.deleted ||
      current.updatedAt <= outgoing.updatedAt ||
      JSON.stringify(base) !== JSON.stringify(this.base())
    )
      return;

    // A second edit can undo the first while its PUT is in flight. Compare it against
    // the accepted write, including any other browser's changes from a conflict retry.
    if (sameDocument(stored, outgoing)) this.acknowledge(stored);
    else this.takeOver(outgoing, current, stored);
  }

  /** Takes the document the server stored, with what `current` has changed since `sent`. */
  private takeOver(
    sent: OptionSettingsDocument,
    current: OptionSettingsDocument,
    stored: OptionSettingsDocument,
  ): void {
    const settings = mergeDeviceEdits({ document: sent, complete: true }, current, stored);
    writeOptionSettings({ ...current, updatedAt: this.nextTimestamp(stored.updatedAt + 1), settings }, this.storage);
    this.acknowledge(stored);
  }

  /** Reads the server's document, or nothing when the request fails. `document` is missing where the server has none. */
  private async read(cache?: RequestCache): Promise<{ readonly document?: OptionSettingsDocument } | undefined> {
    if (currentLibraryOwner() === UNVERIFIED_OWNER || currentLibraryOwner() === LOCAL_OWNER) return undefined;
    const owner = currentLibraryOwner();
    const local = this.local();
    try {
      const response = await this.send(() => ({
        ...(cache ? { cache } : {}),
        // The server's document is about as large as the one this browser holds of it.
        signal: requestTimeout(local ? bytesOf(JSON.stringify(local)) : 0),
      }));
      if (!response.ok) return undefined;
      const document = response.status === 204 ? undefined : parseOptionSettingsDocument(await response.text());
      if (owner !== currentLibraryOwner()) return undefined;
      if (document) this.clock = Math.max(this.clock, document.updatedAt);
      return document ? { document } : {};
    } catch {
      return undefined;
    }
  }

  /** Sends `document`, changed since `base`, and answers what the server has then. */
  private async request(
    document: OptionSettingsDocument,
    base = this.base(),
    retry = true,
  ): Promise<OptionSettingsDocument | undefined> {
    if (currentLibraryOwner() === UNVERIFIED_OWNER || currentLibraryOwner() === LOCAL_OWNER) return undefined;
    try {
      const owner = currentLibraryOwner();
      const conditional = owner?.startsWith('account-');
      const body = JSON.stringify(document);
      const bytes = bytesOf(body);
      const response = await this.send(() => ({
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          ...(conditional ? { 'be-music-settings-base': String(base?.document.updatedAt ?? -1) } : {}),
        },
        body,
        signal: requestTimeout(bytes),
        // A page that closes takes a larger document's request with it, and the next visit sends what is stored here.
        keepalive: bytes <= KEEPALIVE_MAX_BYTES,
      }));
      if (owner !== currentLibraryOwner()) return undefined;
      if (response.ok || response.status === 413) this.refusedForSize = !response.ok;
      if (conditional && response.status === 409 && retry && !this.resetting) {
        const remote = (await this.read('no-store'))?.document;
        if (!remote || this.resetting) return undefined;
        // What changed here in the meantime is sent by the page that changed it. Another tab may have reset the options.
        const current = this.local();
        if (current ? !sameDocument(current, document) : this.documentSeen) return undefined;
        return this.request(
          {
            version: 0,
            updatedAt: this.nextTimestamp(remote.updatedAt + 1),
            settings: remote.deleted ? keptThroughDeletion(base, document) : mergeDeviceEdits(base, document, remote),
          },
          { document: remote, complete: true },
          false,
        );
      }
      if (!response.ok) return undefined;
      const stored = parseOptionSettingsDocument(await response.text());
      if (stored) this.clock = Math.max(this.clock, stored.updatedAt);
      return stored;
    } catch {
      return undefined;
    }
  }
}

export const optionSettingsSync = new OptionSettingsSync();
