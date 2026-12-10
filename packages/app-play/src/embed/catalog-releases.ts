// The releases a `?catalog=` embed lists (docs/player-browser-integration.md, "Preview a Registry release"): every
// release of the catalog, each read as `?release=` reads one, in the catalog's order. The reads are wired in by the
// caller, so this runs in Node against fakes.
import type { LibraryChart } from '@be-music/player-scene-model';
import type { BrowserDroppedFile } from '@be-music/player-browser/collection';
import type { CatalogEntry } from '@be-music/registry-schema';

/** The most releases one embed reads: a catalog longer than this lists its first ones. */
export const EMBED_CATALOG_MAX_RELEASES = 100;

/** Releases read at once. */
const READS_AT_ONCE = 4;

/** What `readCatalogReleases` needs: the catalog walk and the read of one release. */
export interface CatalogReleaseReaders {
  readCatalog(catalogURL: string): Promise<{ target: { name: string }; entries: CatalogEntry[] }>;
  readRelease(manifestURL: string, entry: CatalogEntry): Promise<{ folder: string; files: BrowserDroppedFile[] }>;
  /** Called as each release is read, or fails. */
  onProgress?(done: number, total: number): void;
}

export interface CatalogReleases {
  /** The catalog's subject: the Compilation's title, the Artist's name. */
  name: string;
  /** The files of every release read, each release in its own folder. */
  files: BrowserDroppedFile[];
  /** The folders of the releases read, in the catalog's order. */
  folders: string[];
  /** The releases that could not be read, and why. */
  failures: Array<{ title: string; reason: string }>;
  /** Entries left out past `EMBED_CATALOG_MAX_RELEASES`. */
  omitted: number;
}

/**
 * The catalog's entries to read: each release once, a Compilation's in its order (`position`), at most
 * `EMBED_CATALOG_MAX_RELEASES`.
 */
export function catalogReleaseEntries(entries: readonly CatalogEntry[]): CatalogEntry[] {
  const seen = new Set<string>();
  const unique = entries.filter((entry) => !seen.has(entry.releaseId) && seen.add(entry.releaseId));
  const ordered = unique
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => (a.entry.position ?? a.index) - (b.entry.position ?? b.index) || a.index - b.index)
    .map(({ entry }) => entry);
  return ordered.slice(0, EMBED_CATALOG_MAX_RELEASES);
}

/**
 * Reads every release of the catalog at `catalogURL`. A release that fails is left out and reported; when none can be
 * read, throws the first failure.
 */
export async function readCatalogReleases(
  catalogURL: string,
  readers: CatalogReleaseReaders,
): Promise<CatalogReleases> {
  const catalog = await readers.readCatalog(catalogURL);
  const entries = catalogReleaseEntries(catalog.entries);
  const results: Array<{ folder: string; files: BrowserDroppedFile[] } | { error: unknown }> = Array.from({
    length: entries.length,
  });
  let next = 0;
  let done = 0;
  readers.onProgress?.(0, entries.length);
  const worker = async () => {
    for (let index = next++; index < entries.length; index = next++) {
      try {
        const entry = entries[index]!;
        results[index] = await readers.readRelease(entry.manifestURL, entry);
      } catch (error) {
        results[index] = { error };
      }
      done += 1;
      readers.onProgress?.(done, entries.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(READS_AT_ONCE, entries.length) }, worker));
  const files: BrowserDroppedFile[] = [];
  const folders: string[] = [];
  const failures: CatalogReleases['failures'] = [];
  for (const [index, result] of results.entries()) {
    if (result === undefined) continue;
    if ('error' in result) {
      const { error } = result;
      failures.push({ title: entries[index]!.title, reason: error instanceof Error ? error.message : String(error) });
    } else {
      files.push(...result.files);
      folders.push(result.folder);
    }
  }
  if (entries.length > 0 && folders.length === 0) {
    throw new Error(failures[0]?.reason ?? 'no release could be read');
  }
  return {
    name: catalog.target.name,
    files,
    folders,
    failures,
    omitted: new Set(catalog.entries.map((entry) => entry.releaseId)).size - entries.length,
  };
}

/**
 * The charts in the order of their releases' folders, each release's charts in the order they came; a chart in no
 * listed folder goes last.
 */
export function orderChartsByFolder(charts: readonly LibraryChart[], folders: readonly string[]): LibraryChart[] {
  const rank = (chart: LibraryChart) => {
    const index = folders.findIndex((folder) => chart.chartPath.startsWith(`${folder}/`));
    return index === -1 ? folders.length : index;
  };
  return charts
    .map((chart, index) => ({ chart, index, rank: rank(chart) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ chart }) => chart);
}
