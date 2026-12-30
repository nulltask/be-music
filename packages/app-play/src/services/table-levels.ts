// The level of a chart in each of the player's difficulty tables, which bmz-player's ids name on a skin's decide, play
// and result screens. The classic select screens list no table, so no folder of theirs asks for the song lists: they are
// read here, for a theme that can name them, and only the levels and the hashes are kept.

import type { TableFetchText } from '@be-music/player-engine/course';
import type { HostChartFacts } from '@be-music/player-browser/collection';
import { parseTableSongs, type TableSong } from '../course-table-songs.ts';
import type { TableInfo } from './table-charts.ts';

type ListedChart = Pick<TableSong, 'level' | 'md5' | 'sha256'>;
type ChartHashes = NonNullable<HostChartFacts['hashes']>;

export interface TableLevelsDeps {
  /** The tables imported this visit, in the player's order. A table imported again is another object. */
  readonly tables: () => readonly Pick<TableInfo, 'dataURL' | 'symbol'>[];
  /** Whether the theme in use can name the tables: nothing is read otherwise. */
  readonly wanted: () => boolean;
  /** Reads a table's song list, through the copies kept of it. */
  readonly fetchText: (signal: AbortSignal) => TableFetchText;
  /** Runs a read in the background, stopped by a play and started again after it (`LibraryRefresh.run`). */
  readonly run: (work: (signal: AbortSignal) => Promise<void>) => Promise<void>;
  readonly warn: (message: string, error: unknown) => void;
}

/**
 * Whether a table lists the chart: by its SHA-256 when both name one, else by its MD5. Two MD5s that differ rule a chart
 * out, as in bmz-player.
 */
function lists(listed: ListedChart, chart: ChartHashes): boolean {
  const same = (key: 'md5' | 'sha256'): boolean | undefined =>
    listed[key] === undefined || chart[key] === undefined ? undefined : listed[key] === chart[key];
  const md5 = same('md5');
  return md5 !== false && (same('sha256') ?? md5 ?? false);
}

export class TableLevels {
  private readonly deps: TableLevelsDeps;
  private readonly charts = new Map<string, readonly ListedChart[]>();
  /** The tables whose song list was asked for. One that could not be read waits until its table is imported again. */
  private readonly asked = new WeakSet<object>();
  private refreshing = false;

  public constructor(deps: TableLevelsDeps) {
    this.deps = deps;
  }

  /** The chart's level in each table that lists it, with the table's symbol; the first of a table's equal levels. */
  public of(chart: ChartHashes | undefined): string[] {
    if (chart === undefined) return [];
    return this.deps.tables().flatMap(({ dataURL, symbol = '' }) => {
      const listed = dataURL === undefined ? [] : (this.charts.get(dataURL) ?? []);
      const levels = listed.filter((each) => lists(each, chart)).map(({ level }) => `${symbol}${level}`);
      return [...new Set(levels)].filter((level) => level !== '');
    });
  }

  /** Reads the song lists of the tables imported since the last read, one after another. */
  public async refresh(): Promise<void> {
    // A read under way also takes the tables imported meanwhile.
    if (this.refreshing || !this.deps.wanted() || this.next() === undefined) return;
    this.refreshing = true;
    try {
      await this.deps.run((signal) => this.readNew(signal));
    } finally {
      this.refreshing = false;
    }
  }

  private next(): { table: object; dataURL: string } | undefined {
    for (const table of this.deps.tables()) {
      if (table.dataURL !== undefined && !this.asked.has(table)) return { table, dataURL: table.dataURL };
    }
    return undefined;
  }

  private async readNew(signal: AbortSignal): Promise<void> {
    for (let next = this.next(); next !== undefined; next = this.next()) {
      const { table, dataURL } = next;
      try {
        const text = await this.deps.fetchText(signal)(dataURL);
        signal.throwIfAborted();
        this.charts.set(
          dataURL,
          parseTableSongs(text).map(({ level, md5, sha256 }) => ({
            level,
            ...(md5 !== undefined ? { md5 } : {}),
            ...(sha256 !== undefined ? { sha256 } : {}),
          })),
        );
      } catch (error) {
        signal.throwIfAborted();
        this.deps.warn(`difficulty table levels failed: ${dataURL}`, error);
      }
      this.asked.add(table);
    }
  }
}
