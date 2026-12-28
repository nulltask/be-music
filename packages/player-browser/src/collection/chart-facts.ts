/**
 * What the player and the library have on a chart beside the chart itself: the best record, the other charts of its
 * folder with their lamps, its text file, its replays. A classic skin draws them on every screen from select to result,
 * so each screen takes them (`SceneChartFacts`).
 */

import type { LR2RecordSlot, PlayerTotals } from '@be-music/player-engine/records';
import type { ClearLamp } from '@be-music/player-engine/ruleset';
import type { ChartRanking, LibraryChart } from '@be-music/player-scene-model';
import type { BeMusicChartBestRecord } from '@be-music/player-skin-sdk';
import { hasReadtextForChart } from './readtext.ts';
import type { BrowserChartCollection } from './types.ts';

/** A chart of a chart's folder, with the player's lamp on it (absent for one never played). */
export interface ChartFolderEntry {
  readonly chart: LibraryChart;
  readonly lamp?: ClearLamp;
}

/**
 * What a host keeps of a chart and of the player beside the library and the best records. Each part is optional: a skin
 * shows nothing for the ones the host leaves out.
 */
export interface HostChartFacts {
  /** The best records of the plays LR2 keeps a lamp of their own for (D-BATTLE, SP TO DP, EXTRA MODE). */
  readonly separateLamps?: Readonly<Partial<Record<LR2RecordSlot, BeMusicChartBestRecord>>>;
  /** The chart's internet ranking, and the rival to compare with; no ranking is read when absent. */
  readonly ranking?: ChartRanking;
  /** What the player has played over every chart. */
  readonly playerTotals?: PlayerTotals;
  /** The hashes of the chart's file, in lowercase hex, when the host has worked them out. */
  readonly hashes?: { readonly md5?: string; readonly sha256?: string };
  /** The difficulty table and its level the play was picked from, as they are listed. */
  readonly table?: { readonly name: string; readonly level: string };
  /**
   * The chart's level in each difficulty table that lists it, with the table's symbol (`★11`), in the order the player
   * keeps the tables; empty or absent for a chart no table is known to list.
   */
  readonly tableLevels?: readonly string[];
  /** The host itself: its name with the version, and the name of the internet ranking it reads. */
  readonly app?: { readonly version?: string; readonly rankingName?: string };
}

/** What the player and the library have on a chart beside the chart itself. */
export interface SceneChartFacts extends HostChartFacts {
  /** The player's best record on the chart, as it stood before the play the screen is of; absent without one. */
  readonly record?: BeMusicChartBestRecord;
  /** The charts of the chart's folder, itself included, in the library's order. */
  readonly siblings: readonly ChartFolderEntry[];
  /** Whether the chart's folder has a text file (its README). */
  readonly readme: boolean;
  /** Whether the player has a replay of the chart. */
  readonly replayExists: boolean;
}

/** Whether two charts are of one track: the same source, and the same directory inside it. */
export function isSameTrack(left: LibraryChart, right: LibraryChart): boolean {
  return trackKey(left) === trackKey(right);
}

function trackKey(chart: LibraryChart): string {
  const slash = Math.max(chart.chartPath.lastIndexOf('/'), chart.chartPath.lastIndexOf('\\'));
  const directory = slash < 0 ? '' : chart.chartPath.slice(0, slash).replaceAll('\\', '/');
  return `${chart.sourceId}\n${directory}`;
}

/** The charts of a library by track, built once per list: a select screen asks on every step of the cursor. */
const trackIndexes = new WeakMap<
  readonly LibraryChart[],
  { readonly length: number; readonly tracks: ReadonlyMap<string, readonly LibraryChart[]> }
>();

function chartsOfTrack(charts: readonly LibraryChart[], chart: LibraryChart): readonly LibraryChart[] {
  let index = trackIndexes.get(charts);
  // A library that loads grows its list in place.
  if (index === undefined || index.length !== charts.length) {
    const tracks = new Map<string, LibraryChart[]>();
    for (const each of charts) {
      const key = trackKey(each);
      const track = tracks.get(key);
      if (track === undefined) tracks.set(key, [each]);
      else track.push(each);
    }
    index = { length: charts.length, tracks };
    trackIndexes.set(charts, index);
  }
  return index.tracks.get(trackKey(chart)) ?? [];
}

/** The {@link SceneChartFacts} of `chart` in `library`. It walks the files of the chart's source: call it once per change. */
export function resolveSceneChartFacts(
  library: BrowserChartCollection,
  chart: LibraryChart,
  player: {
    readonly recordOf: (chart: LibraryChart) => BeMusicChartBestRecord | undefined;
    readonly replayExists?: boolean;
    readonly host?: HostChartFacts;
  },
): SceneChartFacts {
  const record = player.recordOf(chart);
  const siblings = chartsOfTrack(library.charts, chart).map((each): ChartFolderEntry => {
    const lamp = player.recordOf(each)?.lamp;
    return lamp === undefined ? { chart: each } : { chart: each, lamp };
  });
  return {
    ...player.host,
    ...(record !== undefined ? { record } : {}),
    // A chart opened on its own (a shared replay's) is in no library; its folder then holds it alone.
    siblings: siblings.length > 0 ? siblings : [{ chart, ...(record !== undefined ? { lamp: record.lamp } : {}) }],
    readme: hasReadtextForChart(library, chart),
    replayExists: player.replayExists ?? false,
  };
}
