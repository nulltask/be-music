// What the app keeps of a chart and of the player beside the library, as the classic skins read it (`HostChartFacts`).

import type { HostChartFacts } from '@be-music/player-browser/collection';
import type { LibraryChart, LibraryFolder } from '@be-music/player-scene-model';
import type { ChartSummaries } from './chart-summaries.ts';
import type { RecordsService } from './records.ts';

export interface ChartHostFactsDeps {
  readonly records: Pick<RecordsService, 'separateLampRecords' | 'peekChartHashes' | 'playerTotals'>;
  readonly chartSummaries: Pick<ChartSummaries, 'ranking'>;
  /** The app's version. */
  readonly version: string | undefined;
}

/**
 * The difficulty table among `tables` and its level whose list, opened at `path` (the labels of the open folders), holds
 * `chart`: where a play of it was picked, as beatoraja names the table of a play only when it started from one.
 */
export function pickedTableOf(
  chart: LibraryChart,
  path: readonly string[],
  tables: readonly LibraryFolder[] | undefined,
): HostChartFacts['table'] {
  for (const table of tables ?? []) {
    const at = path.indexOf(table.label);
    const level = at < 0 ? undefined : table.folders?.find((folder) => folder.label === path[at + 1]);
    if (level?.charts.some(({ id }) => id === chart.id)) return { name: table.label, level: level.label };
  }
  return undefined;
}

/** The facts of `chart`, or of the player alone on a bar that is not a chart's. It only looks up what is there. */
export function resolveChartHostFacts(
  chart: LibraryChart | undefined,
  { records, chartSummaries, version }: ChartHostFactsDeps,
): HostChartFacts {
  const separateLamps = chart && records.separateLampRecords(chart);
  const hashes = chart && records.peekChartHashes(chart);
  return {
    app: {
      version: version === undefined ? 'Be-Music Play' : `Be-Music Play ${version}`,
      rankingName: 'Be-Music Scoreboard',
    },
    playerTotals: records.playerTotals,
    ranking: chartSummaries.ranking(chart),
    ...(separateLamps !== undefined ? { separateLamps } : {}),
    ...(hashes !== undefined ? { hashes } : {}),
  };
}
