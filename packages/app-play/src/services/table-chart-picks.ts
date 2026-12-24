// The releases the player picked for difficulty table charts several releases deliver, kept across visits (the select
// list spec, §6.5). A pick names the Distribution, not the release, so a newer release of it stands for the chart too.
import { libraryKey } from './library-owner.ts';
import type { OfferedEntry } from './registry-offer.ts';

/** `localStorage` key of the picks. */
export const TABLE_CHART_PICKS_STORAGE_KEY = 'be-music.table-chart-picks';

/** What a pick of `entry` is kept as: its Registry and its Distribution. */
export const tableChartPickOf = ({ issuer, entry }: OfferedEntry): string => `${issuer} ${entry.distributionId}`;

/** Stored picks by the chart's key (`tableSongKey`); anything malformed is left out. */
export function parseTableChartPicks(raw: string | null | undefined): Map<string, string> {
  try {
    const value: unknown = JSON.parse(raw ?? '{}');
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return new Map();
    return new Map(Object.entries(value).filter((pick): pick is [string, string] => typeof pick[1] === 'string'));
  } catch {
    return new Map();
  }
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** The picks, kept in `storage`; blocked storage keeps them for this visit only. */
export class TableChartPicks {
  private readonly storageKey = libraryKey(TABLE_CHART_PICKS_STORAGE_KEY);
  private readonly picks: Map<string, string>;
  private readonly storage: () => Store | undefined;

  public constructor(storage: () => Store | undefined = () => globalThis.localStorage) {
    this.storage = storage;
    this.picks = parseTableChartPicks(this.attempt((store) => store.getItem(this.storageKey)));
  }

  /** The one of `entries` that stands for the chart `key`: the only one, else the one picked, if it is still there. */
  public of(key: string, entries: readonly OfferedEntry[]): OfferedEntry | undefined {
    const pick = this.picks.get(key);
    if (pick !== undefined) return entries.find((entry) => tableChartPickOf(entry) === pick);
    return entries.length === 1 ? entries[0] : undefined;
  }

  public set(key: string, entry: OfferedEntry): void {
    this.picks.set(key, tableChartPickOf(entry));
    this.attempt((store) => store.setItem(this.storageKey, JSON.stringify(Object.fromEntries(this.picks))));
  }

  private attempt<T>(use: (store: Store) => T): T | undefined {
    try {
      const store = this.storage();
      return store === undefined ? undefined : use(store);
    } catch {
      return undefined; // Private mode or a full quota.
    }
  }
}
