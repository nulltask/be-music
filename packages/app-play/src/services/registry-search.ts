// The built-in select screen's search of the Be-Music Registry (select-library spec §4.7): the library's results are
// listed at once, and the Registry's follow when its answer comes, after a pause in typing. `GET /v0/tracks?q=` finds
// tracks; each track's catalog gives the charts of the release the search named, which are listed as rows to try.

import type { LibraryChart, LibraryRegistrySearch } from '@be-music/player-scene-model';
import { catalogURLOf, readCatalog } from './registry-library.ts';
import type { OfferedEntry } from './registry-offer.ts';

/** How many tracks a search lists, and how long the typing pauses before the Registry is asked. */
export const REGISTRY_SEARCH_LIMIT = 20;
export const REGISTRY_SEARCH_DELAY_MS = 350;
/** How many track catalogs are read at once. */
const CATALOG_CONCURRENCY = 4;
const SEARCH_TIMEOUT_MS = 15_000;

/** A track `GET /v0/tracks?q=` found: the track and the Distribution and Release that matched. */
export interface RegistryTrackHit {
  readonly trackId: string;
  readonly distributionId: string;
  readonly releaseId: string;
}

/** The tracks of a `GET /v0/tracks` page, in its order; anything malformed is left out. */
export function registryTrackHits(body: unknown): RegistryTrackHit[] {
  const items = (body as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) throw new Error('The track search answered no list.');
  return items.flatMap((item: unknown) => {
    const hit = item as { id?: unknown; distributionId?: unknown; release?: { id?: unknown } } | null;
    const trackId = hit?.id;
    const distributionId = hit?.distributionId;
    const releaseId = hit?.release?.id;
    return typeof trackId === 'string' && typeof distributionId === 'string' && typeof releaseId === 'string'
      ? [{ trackId, distributionId, releaseId }]
      : [];
  });
}

/** Whether a search text is sent to the Registry: a text search, not a chart filter expression (`?…`). */
export function searchesRegistry(text: string): boolean {
  const trimmed = text.trim();
  return trimmed !== '' && !trimmed.startsWith('?');
}

export interface RegistrySearchDeps {
  /** The Registry this page reads; `undefined` when it has none. */
  readonly origin: () => string | undefined;
  readonly fetch: typeof fetch;
  /** A track's catalog entries, with the Registry that issued them; read with the current query. */
  readonly readTrack: (origin: string, trackId: string, signal: AbortSignal) => Promise<readonly OfferedEntry[]>;
  /** Lists the entries found as rows (`RegistryCatalogCharts.listSearchCharts`), and returns their rows, in order. */
  readonly list: (entries: readonly OfferedEntry[]) => readonly LibraryChart[];
  /** Gives the select screen the library again with the search as it is now. */
  readonly relist: () => unknown;
  readonly setTimeout: (run: () => void, ms: number) => unknown;
  readonly clearTimeout: (handle: unknown) => void;
  readonly warn: (message: string, error: unknown) => void;
}

/** A track's catalog read through `readCatalog`, as `RegistrySearchDeps.readTrack`. */
export async function readTrackEntries(
  origin: string,
  trackId: string,
  signal?: AbortSignal,
): Promise<readonly OfferedEntry[]> {
  const catalog = await readCatalog(catalogURLOf(origin, { type: 'track', id: trackId }), fetch, signal);
  return catalog.entries.map((entry) => ({ issuer: catalog.issuer, entry }));
}

export class RegistrySearch {
  private state: LibraryRegistrySearch | undefined;
  private entries: OfferedEntry[] = [];
  private readonly seenCursors = new Set<string>();
  private nextCursor?: string;
  private timer: unknown;
  private controller: AbortController | undefined;
  /** Cache only completed matches. A new release requires a fresh catalog. */
  private readonly tracks = new Map<string, OfferedEntry[]>();
  private readonly deps: RegistrySearchDeps;

  public constructor(deps: Partial<RegistrySearchDeps> & Pick<RegistrySearchDeps, 'origin' | 'list' | 'relist'>) {
    this.deps = {
      fetch: (input, init) => fetch(input, init),
      readTrack: readTrackEntries,
      setTimeout: (run, ms) => setTimeout(run, ms),
      clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      warn: (message, error) => console.warn(message, error),
      ...deps,
    };
  }

  /** The search for `LibraryCategorySources.registrySearch`, or `undefined` when nothing is searched. */
  public current(): LibraryRegistrySearch | undefined {
    return this.state;
  }

  /**
   * Searches the Registry for `text` once the typing pauses: until its answer comes, the search says it runs. A chart
   * filter expression and an empty text search nothing, and a newer text drops the search before it.
   */
  public search(text: string): void {
    this.entries = [];
    this.seenCursors.clear();
    this.nextCursor = undefined;
    this.deps.clearTimeout(this.timer);
    this.controller?.abort();
    this.controller = undefined;
    const origin = this.deps.origin();
    if (origin === undefined || !searchesRegistry(text)) {
      if (this.state === undefined) return;
      this.state = undefined;
      this.deps.list([]);
      this.deps.relist();
      return;
    }
    this.state = { query: text, state: 'searching', charts: [] };
    this.deps.relist();
    const controller = new AbortController();
    this.controller = controller;
    this.timer = this.deps.setTimeout(() => void this.run(origin, text, controller), REGISTRY_SEARCH_DELAY_MS);
  }

  public more(id: string): void {
    const state = this.state;
    const origin = this.deps.origin();
    if (!origin || state?.state !== 'done' || state.moreId !== id || !this.nextCursor || !this.controller) return;
    this.state = { query: state.query, state: 'searching', charts: state.charts };
    this.deps.relist();
    void this.run(origin, state.query, this.controller, this.nextCursor);
  }

  private async run(origin: string, text: string, controller: AbortController, cursor?: string): Promise<void> {
    const previous = this.state?.charts ?? [];
    const { signal } = controller;
    if (signal.aborted) return;
    const deadline = this.deps.setTimeout(() => {
      if (signal.aborted) return;
      controller.abort();
      this.state = { query: text, state: 'failed', charts: previous };
      this.deps.relist();
    }, SEARCH_TIMEOUT_MS);
    let next: LibraryRegistrySearch;
    try {
      const url = new URL('/v0/tracks', origin);
      url.searchParams.set('q', text.trim());
      url.searchParams.set('limit', String(REGISTRY_SEARCH_LIMIT));
      if (cursor) url.searchParams.set('cursor', cursor);
      const response = await this.deps.fetch(url.href, { credentials: 'omit', signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body: unknown = await response.json();
      const hits = registryTrackHits(body);
      const token = (body as { nextCursor?: unknown }).nextCursor;
      if (
        token != null &&
        (typeof token !== 'string' ||
          !/^\d{1,16}\.[0-9a-f-]{36}$/.test(token) ||
          this.seenCursors.has(token) ||
          !hits.length)
      )
        throw new Error('Invalid Registry search cursor');
      const found = await this.entriesOf(origin, hits, signal);
      if (signal.aborted) return;
      const combined = [...this.entries, ...found];
      const charts = this.deps.list(combined);
      this.entries = combined;
      this.nextCursor = token ?? undefined;
      if (token) this.seenCursors.add(token);
      next = { query: text, state: 'done', charts, ...(token ? { moreId: 'registry-search:' + token } : {}) };
    } catch (error) {
      if (signal.aborted) return;
      this.deps.warn('The Registry could not be searched', error);
      next = { query: text, state: 'failed', charts: previous };
    } finally {
      this.deps.clearTimeout(deadline);
    }
    this.state = next;
    this.deps.relist();
  }

  /** The entries of the releases the hits name, in the hits' order: a catalog that cannot be read gives none. */
  private async entriesOf(
    origin: string,
    hits: readonly RegistryTrackHit[],
    signal: AbortSignal,
  ): Promise<OfferedEntry[]> {
    const results: OfferedEntry[][] = hits.map(() => []);
    let next = 0;
    const worker = async () => {
      while (next < hits.length && !signal.aborted) {
        const index = next++;
        const hit = hits[index]!;
        const key = JSON.stringify([origin, hit.trackId, hit.distributionId, hit.releaseId]);
        const cached = this.tracks.get(key);
        if (cached) {
          results[index] = cached;
          continue;
        }
        try {
          const entries = await this.deps.readTrack(origin, hit.trackId, signal);
          if (signal.aborted) return;
          const matches = entries.filter(
            ({ issuer, entry }) =>
              issuer === origin &&
              entry.trackId === hit.trackId &&
              entry.distributionId === hit.distributionId &&
              entry.releaseId === hit.releaseId,
          );
          if (matches.length) this.tracks.set(key, matches);
          results[index] = matches;
        } catch (error) {
          if (signal.aborted) return;
          this.deps.warn(`The track ${hit.trackId} could not be read`, error);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CATALOG_CONCURRENCY, hits.length) }, worker));
    return results.flat();
  }
}
