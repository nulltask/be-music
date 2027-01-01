import { sourceAddedAt } from './source-additions.ts';
import type { LibraryChart, LibraryFolder } from '@be-music/player-scene-model';
import { optionSettingsSync } from '../option-settings-sync.ts';
import { currentLibraryOwner, storageKey, UNVERIFIED_OWNER } from './library-owner.ts';
import { registryOrigin } from '../service-links.ts';
import { parseRegistryChartRowId, registryChartRowId } from './registry-catalog-charts.ts';
import type { LibraryCatalogEntries, SubscriptionRequest } from './registry-library.ts';
import { sendWithSession } from '../session-renewal.ts';
import { SharedStore } from '../shared-store.ts';

const keyOf = (target: SubscriptionRequest) => target.type + ':' + target.id;

const PATH = '/api/library-preferences';
const containerId = /^(artist|team|package):[0-9a-f-]{36}$/;

interface Preferences {
  revision: number;
  folders: string[];
  excluded: string[];
}

/** The choices of `value`, as they are stored or as the server has them. */
function choicesOf(value: unknown): Pick<Preferences, 'folders' | 'excluded'> {
  const { folders, excluded } = (value ?? {}) as { folders?: unknown; excluded?: unknown };
  const ids = (list: unknown) => (Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : []);
  return { folders: ids(folders), excluded: ids(excluded) };
}

/**
 * The choices to store for an account that a guest was merged into: its own, stored as `account`, with what the guest
 * chose for charts and folders the account chose nothing for. They count as edits, for {@link LibraryMembership.sync}
 * to send.
 */
export function withGuestMembership(account: string | null, guest: unknown): string {
  const saved = (JSON.parse(account ?? '{}') ?? {}) as Record<string, unknown>;
  const own = choicesOf(saved);
  const theirs = choicesOf(guest);
  const about = (id: string) => id.replace(/^include:/, '');
  const chosen = new Set(own.excluded.map(about));
  const folders = theirs.folders.filter((id) => !own.folders.includes(id));
  const excluded = theirs.excluded.filter((id) => !chosen.has(about(id)));
  if (account !== null && folders.length + excluded.length === 0) return account;
  return JSON.stringify({
    ...saved,
    folders: [...own.folders, ...folders],
    excluded: [...own.excluded, ...excluded],
    revision: saved.revision ?? 0,
    dirty: saved.dirty === true || folders.length + excluded.length > 0,
    // What the server had before the guest's, which tells them from the account's.
    base: saved.base ?? (saved.dirty === true ? undefined : saved.revision ? own : { folders: [], excluded: [] }),
  });
}

/** Library choices on the built-in screen. Every subscribed catalog still supplies its source folders. */
export class LibraryMembership {
  private readonly folders = new Set<string>();
  private readonly excluded = new Set<string>();
  private catalogs: readonly LibraryCatalogEntries[] = [];
  private readonly tracks = new Map<string, string>();
  private readonly direct = new Set<string>();
  private listed = new Set<string>();
  private folderRows = new Set<string>();
  private sourceModes = new Set(optionSettingsSync.folderOnlySourceURLs);
  private readonly files = new Map<string, Set<string>>();
  private readonly manifests = new Map<string, string>();
  private readonly sourceRows = new Map<string, Set<string>>();
  private readonly added = new Map<string, number>();
  private readonly releaseDates = new Map<string, number>();
  private readonly includedReleases = new Set<string>();

  public refreshSourceModes(): void {
    const next = new Set(optionSettingsSync.folderOnlySourceURLs);
    if (next.size === this.sourceModes.size && [...next].every((url) => this.sourceModes.has(url))) return;
    this.sourceModes = next;
    this.list(this.catalogs);
    this.relist();
  }

  // File-backed releases have local row IDs. Bind paths only within Registry loads.
  public noteRelease(
    url: string | undefined,
    release: {
      folder: string;
      manifest: { issuer: string; releaseId: string; charts: readonly { sourcePath: string }[] };
    },
  ): void {
    const key = release.manifest.issuer + ':' + release.manifest.releaseId;
    this.files.set(key, new Set(release.manifest.charts.map((c) => release.folder + '/' + c.sourcePath)));
    if (url) this.manifests.set(url, key);
  }

  public selection(
    charts: readonly LibraryChart[],
    loads: readonly {
      addedAt?: number;
      bemuseURL?: string;
      sourceIds: readonly string[];
      registryRows?: ReadonlyMap<string, string | undefined>;
    }[],
  ) {
    const outside = new Set(this.outside());
    const externalFolders: LibraryFolder[] = [];

    const addedSources = new Map<string, number>();
    const servers = new Set<string>();
    const downloads = new Set<string>();
    for (const load of loads) {
      const date = load.bemuseURL ? sourceAddedAt(load.bemuseURL) : load.addedAt;
      for (const id of load.sourceIds) {
        if (date !== undefined) addedSources.set(id, date);
        if (load.bemuseURL && this.sourceModes.has(load.bemuseURL)) servers.add(id);
        if (load.registryRows) downloads.add(id);
      }
    }
    if (!this.sourceModes.size && !addedSources.size && !this.files.size)
      return { outside, externalFolders, addedAtByChart: this.added };
    const addedAtByChart = new Map(this.added);
    const byId = new Map<string, LibraryChart>();
    const byPath = new Map<string, LibraryChart>();
    for (const chart of charts) {
      const date = addedSources.get(chart.sourceId);
      if (date !== undefined) addedAtByChart.set(chart.id, date);
      if (servers.has(chart.sourceId)) outside.add(chart.id);
      if (downloads.has(chart.sourceId)) byPath.set(chart.chartPath, chart);
      if (this.sourceRows.size) byId.set(chart.id, chart);
    }
    for (const [release, date] of this.releaseDates) {
      for (const path of this.files.get(release) ?? []) {
        const row = byPath.get(path);
        if (row) addedAtByChart.set(row.id, Math.max(date, addedAtByChart.get(row.id) ?? 0));
      }
    }
    const included = new Set(this.includedReleases);
    const releases = new Map<string, Set<string>>();
    for (const [url, key] of this.manifests) {
      if (this.sourceModes.has(url)) releases.set(url, new Set([key]));
      else included.add(key);
    }
    for (const { externalURL, issuer, entries } of this.catalogs) {
      if (!externalURL || !this.sourceModes.has(externalURL)) continue;
      releases.set(externalURL, new Set(entries.map((entry) => issuer + ':' + entry.releaseId)));
    }
    for (const url of this.sourceModes) {
      const rows = new Set<LibraryChart>();
      for (const id of this.sourceRows.get(url) ?? []) {
        const row = byId.get(id);
        if (row) rows.add(row);
      }
      for (const key of releases.get(url) ?? []) {
        for (const path of this.files.get(key) ?? []) {
          const row = byPath.get(path);
          if (!row) continue;
          rows.add(row);
          if (!included.has(key)) outside.add(row.id);
        }
      }
      if (rows.size) externalFolders.push({ label: url, charts: [...rows], ordered: true });
    }
    return { outside, externalFolders, addedAtByChart };
  }

  private readonly owner = currentLibraryOwner();
  private readonly issuer = registryOrigin(globalThis.location?.hostname ?? 'localhost');
  private revision = 0;
  private base: Pick<Preferences, 'folders' | 'excluded'> | undefined = { folders: [], excluded: [] };
  private dirty = false;
  /** Counts the changes made here and those taken over from another tab: a response to an older state applies to none. */
  private edits = 0;
  private queue = Promise.resolve();
  private readonly listeners = new Set<() => void>();
  private readonly relist: () => unknown;
  /** The choices as stored, which every tab of the profile changes. */
  private readonly store: SharedStore;
  public constructor(relist: () => unknown) {
    this.relist = relist;
    this.store = new SharedStore({
      key: storageKey('be-music.library-membership'),
      storage: () => (this.owner === UNVERIFIED_OWNER ? undefined : globalThis.localStorage),
      read: (text) => this.read(text),
      write: () =>
        JSON.stringify({
          folders: [...this.folders],
          excluded: [...this.excluded],
          revision: this.revision,
          dirty: this.dirty,
          base: this.base,
        }),
    });
  }

  /** Makes the choices stored as `text` the ones in memory; without a readable one, those in memory stay. */
  private read(text: string | null): boolean {
    let saved: Record<string, unknown>;
    try {
      const value: unknown = JSON.parse(text ?? '{}');
      if (typeof value !== 'object' || value === null) return false;
      saved = value as Record<string, unknown>;
    } catch {
      return false;
    }
    for (const [name, set] of [
      ['folders', this.folders],
      ['excluded', this.excluded],
    ] as const) {
      const ids = saved[name];
      set.clear();
      if (Array.isArray(ids)) for (const id of ids) if (typeof id === 'string') set.add(id);
    }
    const { revision } = saved;
    this.revision = typeof revision === 'number' && Number.isSafeInteger(revision) ? revision : 0;
    this.dirty = saved.dirty === true || (revision === undefined && (this.folders.size > 0 || this.excluded.size > 0));
    const base = saved.base as Preferences | null | undefined;
    if (
      base &&
      [base.folders, base.excluded].every((ids) => Array.isArray(ids) && ids.every((id) => typeof id === 'string'))
    )
      this.base = base;
    else if (this.revision)
      this.base = this.dirty ? undefined : { folders: [...this.folders], excluded: [...this.excluded] };
    else this.base = { folders: [], excluded: [] };
    this.edits++;
    return true;
  }

  /** Takes over the choices another tab stored since, and answers whether there were any. */
  private takeOtherTabs(): boolean {
    const edits = this.edits;
    this.store.refresh();
    if (edits === this.edits) return false;
    this.list(this.catalogs);
    this.relist();
    for (const listener of this.listeners) listener();
    return true;
  }

  public folderOnly(target: SubscriptionRequest): boolean {
    return this.folders.has(keyOf(target));
  }

  public setFolderOnly(target: SubscriptionRequest, value: boolean): void {
    this.edit(() => {
      if (value) this.folders.add(keyOf(target));
      else this.folders.delete(keyOf(target));
    });
  }

  public list(catalogs: readonly LibraryCatalogEntries[]): void {
    this.catalogs = catalogs;
    this.tracks.clear();
    this.direct.clear();
    const included = new Set<string>();
    const folders = new Set<string>();
    this.sourceRows.clear();
    this.includedReleases.clear();
    this.added.clear();
    this.releaseDates.clear();
    const directReleases = new Set<string>();
    for (const [url, key] of this.manifests)
      if (!this.sourceModes.has(url)) {
        directReleases.add(key);
        const date = sourceAddedAt(url);
        if (date) this.releaseDates.set(key, Math.max(date, this.releaseDates.get(key) ?? 0));
      }
    for (const { issuer, entries, subscription, externalURL, subscribedAt } of catalogs) {
      const source = externalURL && this.sourceModes.has(externalURL) ? new Set<string>() : undefined;
      if (source && externalURL) this.sourceRows.set(externalURL, source);
      const rows = source || (subscription && this.folderOnly(subscription)) ? folders : included;
      const date = externalURL ? sourceAddedAt(externalURL) : subscribedAt ? Date.parse(subscribedAt) : undefined;
      for (const entry of entries) {
        const release = issuer + ':' + entry.releaseId;
        if (rows === included) {
          this.includedReleases.add(release);
          if (date && Number.isFinite(date))
            this.releaseDates.set(release, Math.max(date, this.releaseDates.get(release) ?? 0));
        }
        for (const chart of entry.charts ?? []) {
          const id = registryChartRowId(issuer, entry.releaseId, chart.chartId);
          if (rows === included && date && Number.isFinite(date))
            this.added.set(id, Math.max(date, this.added.get(id) ?? 0));
          source?.add(id);
          if (directReleases.has(release)) included.add(id);
          else rows.add(id);
          this.tracks.set(id, 'track:' + issuer + ':' + entry.trackId);
          if (subscription?.type === 'chart' && subscription.id === chart.chartId) this.direct.add(id);
        }
      }
    }
    for (const id of included) folders.delete(id);
    this.listed = included;
    this.folderRows = folders;
  }

  public outside(): ReadonlySet<string> {
    const outside = new Set(this.folderRows);
    if (this.excluded.size) for (const id of this.listed) if (this.isExcluded(id)) outside.add(id);
    return outside;
  }

  public canExclude(id: string): boolean {
    return this.listed.has(id);
  }

  public isExcluded(id: string): boolean {
    return (
      this.excluded.has(id) || (this.trackExcluded(id) && !this.direct.has(id) && !this.excluded.has('include:' + id))
    );
  }

  public trackExcluded(id: string): boolean {
    const track = this.tracks.get(id);
    return track !== undefined && this.excluded.has(track);
  }

  public setTrackExcluded(id: string, value: boolean): void {
    const track = this.tracks.get(id);
    if (!track) return;
    this.edit(() => {
      if (value) this.excluded.add(track);
      else this.excluded.delete(track);
      for (const [row, key] of this.tracks) if (key === track) this.excluded.delete('include:' + row);
    });
  }

  public setExcluded(id: string, value: boolean): void {
    this.edit(() => {
      this.excluded.delete('include:' + id);
      if (value) this.excluded.add(id);
      else {
        this.excluded.delete(id);
        if (this.trackExcluded(id)) this.excluded.add('include:' + id);
      }
    });
  }

  public get pending(): boolean {
    return this.dirty && !!this.owner?.startsWith('account-');
  }

  public onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Makes `change` to the choices as they are stored now, which another tab may have changed too. */
  private edit(change: () => void): void {
    this.store.change(() => {
      change();
      this.dirty = true;
    });
    this.edits++;
    this.save();
    void this.sync();
    this.list(this.catalogs);
    this.relist();
  }

  private save(): void {
    this.store.save();
    for (const listener of this.listeners) listener();
  }

  /** Serialize writes and retry offline changes on the next library refresh. */
  public sync(): Promise<void> {
    if (!this.owner?.startsWith('account-')) return Promise.resolve();
    const owner = this.owner;
    this.queue = this.queue
      .then(() => this.exchange(owner))
      .catch(() => {
        // Preserve the local snapshot and pending flag on network or session failure.
      });
    return this.queue;
  }

  private async exchange(owner: string, retry = true): Promise<void> {
    if (owner !== currentLibraryOwner()) return;
    this.takeOtherTabs();
    const edits = this.edits;
    const shared = (id: string) =>
      parseRegistryChartRowId(id.replace(/^include:/, ''))?.issuer === this.issuer ||
      (id.startsWith('track:' + this.issuer + ':') && /^[0-9a-f-]{36}$/.test(id.slice(this.issuer.length + 7)));
    const outgoing: Preferences = {
      revision: this.revision,
      folders: [...this.folders].filter((id) => containerId.test(id)),
      excluded: [...this.excluded].filter(shared),
    };
    const send = (write: boolean) =>
      sendWithSession(
        () =>
          fetch(PATH, {
            credentials: 'same-origin',
            cache: 'no-store',
            signal: AbortSignal.timeout(5000),
            headers: { 'be-music-library-owner': owner, 'content-type': 'application/json' },
            ...(write ? { method: 'PUT', body: JSON.stringify(outgoing) } : {}),
          }),
        { owner },
      );
    const writing = this.dirty;
    let response = await send(writing);
    const conflict = writing && response.status === 409;
    if (conflict && owner === currentLibraryOwner()) response = await send(false);
    if (!response.ok || owner !== currentLibraryOwner()) return;
    const next = (await response.json()) as Preferences;
    if (owner !== currentLibraryOwner()) return;
    const elsewhere = this.takeOtherTabs();
    if (
      !next ||
      !Number.isSafeInteger(next.revision) ||
      next.revision < this.revision ||
      !Array.isArray(next.folders) ||
      !next.folders.every((id) => typeof id === 'string' && containerId.test(id)) ||
      !Array.isArray(next.excluded) ||
      !next.excluded.every((id) => typeof id === 'string' && shared(id))
    )
      return;
    const sameChoices =
      JSON.stringify(next.folders) === JSON.stringify(outgoing.folders) &&
      JSON.stringify(next.excluded) === JSON.stringify(outgoing.excluded);
    if (edits !== this.edits) {
      // Only advance the base for our own acknowledged write. A queued edit will send the latest choices.
      if (writing && !conflict && next.revision === outgoing.revision + 1 && sameChoices) {
        this.base = next;
        this.revision = next.revision;
        this.save();
      }
      // No edit is queued here for what another tab changed, and its own exchange may have ended on this one's write.
      if (elsewhere && this.dirty && retry) await this.exchange(owner, false);
      return;
    }
    // Replay only local changes since the last acknowledgement. Unchanged entries follow remote removals.
    const merged =
      conflict && this.base
        ? {
            folders: mergeChoices(this.base.folders, outgoing.folders, next.folders),
            excluded: mergeChoices(this.base.excluded, outgoing.excluded, next.excluded),
          }
        : next;
    this.base = next;
    this.revision = next.revision;
    this.dirty = merged.folders !== next.folders || merged.excluded !== next.excluded;
    for (const id of outgoing.folders) this.folders.delete(id);
    for (const id of outgoing.excluded) this.excluded.delete(id);
    for (const id of merged.folders) this.folders.add(id);
    for (const id of merged.excluded) this.excluded.add(id);
    this.save();
    if (!sameChoices) {
      this.list(this.catalogs);
      this.relist();
    }
    if (this.dirty && retry) await this.exchange(owner, false);
  }
}

// A chart exclusion and an explicit inclusion represent opposite choices for one row.
function mergeChoices(base: string[], local: string[], remote: string[]): string[] {
  const choices = (ids: string[]) => new Map(ids.map((id) => [id.replace(/^include:/, ''), id]));
  const before = choices(base),
    after = choices(local),
    result = choices(remote);
  let changed = false;
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const value = after.get(key);
    if (value === before.get(key) || result.get(key) !== before.get(key)) continue;
    if (value === undefined) result.delete(key);
    else result.set(key, value);
    changed = true;
  }
  return changed ? [...result.values()] : remote;
}
