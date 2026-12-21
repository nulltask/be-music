import { libraryKey } from './library-owner.ts';
import { registryChartRowId } from './registry-catalog-charts.ts';
import type { LibraryCatalogEntries, SubscriptionRequest } from './registry-library.ts';

const keyOf = (target: SubscriptionRequest) => target.type + ':' + target.id;

/** Local choices on the built-in screen. Every subscribed catalog still supplies its source folders. */
export class LibraryMembership {
  private readonly folders = new Set<string>();
  private readonly excluded = new Set<string>();
  private readonly key = libraryKey('be-music.library-membership');
  private catalogs: readonly LibraryCatalogEntries[] = [];
  private listed = new Set<string>();
  private folderRows = new Set<string>();

  private readonly relist: () => unknown;
  public constructor(relist: () => unknown) {
    this.relist = relist;
    try {
      const saved = JSON.parse(localStorage.getItem(this.key) ?? '{}') as Record<string, unknown>;
      for (const [name, set] of [
        ['folders', this.folders],
        ['excluded', this.excluded],
      ] as const) {
        const ids = saved[name];
        if (Array.isArray(ids)) for (const id of ids) if (typeof id === 'string') set.add(id);
      }
    } catch {
      // All subscriptions retain their existing meaning when no preference can be read.
    }
  }

  public folderOnly(target: SubscriptionRequest): boolean {
    return this.folders.has(keyOf(target));
  }

  public setFolderOnly(target: SubscriptionRequest, value: boolean): void {
    if (value) this.folders.add(keyOf(target));
    else this.folders.delete(keyOf(target));
    this.save();
    this.list(this.catalogs);
    this.relist();
  }

  public list(catalogs: readonly LibraryCatalogEntries[]): void {
    this.catalogs = catalogs;
    const included = new Set<string>();
    const folders = new Set<string>();
    for (const { issuer, entries, subscription } of catalogs) {
      const rows = subscription && this.folderOnly(subscription) ? folders : included;
      for (const entry of entries)
        for (const chart of entry.charts ?? []) {
          rows.add(registryChartRowId(issuer, entry.releaseId, chart.chartId));
        }
    }
    for (const id of included) folders.delete(id);
    this.listed = included;
    this.folderRows = folders;
  }

  public outside(): ReadonlySet<string> {
    return new Set([...this.folderRows, ...[...this.excluded].filter((id) => this.listed.has(id))]);
  }

  public canExclude(id: string): boolean {
    return this.listed.has(id);
  }

  public isExcluded(id: string): boolean {
    return this.excluded.has(id);
  }

  public setExcluded(id: string, value: boolean): void {
    if (value) this.excluded.add(id);
    else this.excluded.delete(id);
    this.save();
    this.relist();
  }

  private save(): void {
    try {
      localStorage.setItem(this.key, JSON.stringify({ folders: [...this.folders], excluded: [...this.excluded] }));
    } catch {
      // The current visit keeps the choice even when storage is blocked.
    }
  }
}
