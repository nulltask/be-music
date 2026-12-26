// What the app keeps of a chart and of the player beside the library, as the classic skins read it (`HostChartFacts`).

import type { HostChartFacts } from '@be-music/player-browser/collection';
import type { LibraryChart } from '@be-music/player-scene-model';
import type { ChartSummaries } from './chart-summaries.ts';
import type { RecordsService } from './records.ts';

export interface ChartHostFactsDeps {
  readonly records: Pick<RecordsService, 'separateLampRecords' | 'peekChartHashes' | 'playerTotals'>;
  readonly chartSummaries: Pick<ChartSummaries, 'ranking'>;
  /** The app's version. */
  readonly version: string | undefined;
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
