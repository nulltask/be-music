/**
 * What the beatoraja select view's skin reads of a folder bar: how many of its charts hold each clear lamp and each rank
 * (`DirectoryBar.updateFolderStatus`). The focused folder's are counted the first time a skin asks and kept until what the
 * screen shows changes. The other folders on the list get theirs a few a frame, once per list, as beatoraja's loader
 * thread fills them in after a folder is opened.
 */

import { countBeatorajaFolderRanks } from '@be-music/skin-beatoraja/scene';
import {
  chartMatchesKeysFilter,
  isPlayableListing,
  type FolderLampCounts,
  type KeysFilter,
  type LibraryChart,
  type LibraryFolder,
} from '@be-music/player-scene-model';
import { CLEAR_LAMPS, type ClearLamp } from '@be-music/player-engine/ruleset';

/** The best record of a chart, as the counts read it. */
export interface FolderChartRecord {
  readonly lamp: ClearLamp;
  readonly exScore?: number;
}

/** A folder's charts by lamp and by rank. */
export interface FolderStatus {
  readonly lamps: FolderLampCounts;
  readonly ranks: readonly number[];
}

/**
 * Counts the charts of `folder`, and of the folders inside it, that the MODE filter shows and the player can play, as
 * beatoraja counts those with a file. Each counts once.
 */
export function countFolderStatus(
  folder: Pick<LibraryFolder, 'charts' | 'folders'>,
  keysFilter: KeysFilter,
  recordOf: (chart: LibraryChart) => FolderChartRecord | undefined,
): FolderStatus {
  const listed = new Map<string, LibraryChart>();
  const collect = ({ charts, folders }: Pick<LibraryFolder, 'charts' | 'folders'>): void => {
    for (const chart of charts) {
      if (!listed.has(chart.id) && isPlayableListing(chart) && chartMatchesKeysFilter(chart, keysFilter)) {
        listed.set(chart.id, chart);
      }
    }
    for (const inner of folders ?? []) collect(inner);
  };
  collect(folder);
  const lamps = Object.fromEntries(CLEAR_LAMPS.map((lamp) => [lamp, 0])) as Record<ClearLamp, number>;
  const ranked = [...listed.values()].map((chart) => {
    const record = recordOf(chart);
    lamps[record?.lamp ?? 'NO_PLAY'] += 1;
    const notes = chart.catalogStats === undefined ? chart.totalNotes : chart.catalogStats.noteCount;
    return { notes, exScore: record?.exScore };
  });
  return {
    lamps: { total: listed.size, playable: listed.size, lamps },
    ranks: countBeatorajaFolderRanks(ranked),
  };
}

/** How many charts a frame counts for the folders off the cursor before it leaves the rest to the next one. */
const LISTED_CHARTS_PER_FRAME = 2000;

/** The charts listed in a folder and the folders inside it: what counting it goes through. */
function folderSize({ charts, folders }: Pick<LibraryFolder, 'charts' | 'folders'>): number {
  return (folders ?? []).reduce((size, inner) => size + folderSize(inner), charts.length);
}

/** The counts of the folders on the list. */
export class FolderStatusCache {
  private kept: { folder: LibraryFolder; keysFilter: KeysFilter; revision: number; status: FolderStatus } | undefined;
  private listed = new WeakMap<LibraryFolder, { list: number; keysFilter: KeysFilter; status: FolderStatus }>();
  /** The list shown, by number: each counts its folders once. */
  private list = 0;
  private charts = 0;

  /**
   * The counts of the focused `folder`, made again once the filter or `revision` (`SelectFrame.revision`) changed. Its
   * bar keeps them as the cursor leaves it.
   */
  public read(
    folder: LibraryFolder,
    keysFilter: KeysFilter,
    revision: number,
    recordOf: (chart: LibraryChart) => FolderChartRecord | undefined,
  ): FolderStatus {
    const { kept } = this;
    if (kept !== undefined && kept.folder === folder && kept.keysFilter === keysFilter && kept.revision === revision) {
      return kept.status;
    }
    const status = countFolderStatus(folder, keysFilter, recordOf);
    this.kept = { folder, keysFilter, revision, status };
    this.listed.set(folder, { list: this.list, keysFilter, status });
    return status;
  }

  /** Another list is shown, or the screen was entered again: its folders are counted anew. */
  public startList(): void {
    this.list += 1;
  }

  /** A frame begins: it can count another {@link LISTED_CHARTS_PER_FRAME} charts for {@link readListed}. */
  public startFrame(): void {
    this.charts = 0;
  }

  /**
   * The counts of a folder on the list, made once per list and filter. Until this frame or a later one gets to it, those
   * of the list before, or none.
   */
  public readListed(
    folder: LibraryFolder,
    keysFilter: KeysFilter,
    recordOf: (chart: LibraryChart) => FolderChartRecord | undefined,
  ): FolderStatus | undefined {
    const kept = this.listed.get(folder);
    if (kept !== undefined && kept.list === this.list && kept.keysFilter === keysFilter) return kept.status;
    if (this.charts >= LISTED_CHARTS_PER_FRAME) return kept?.status;
    this.charts += folderSize(folder);
    const status = countFolderStatus(folder, keysFilter, recordOf);
    this.listed.set(folder, { list: this.list, keysFilter, status });
    return status;
  }
}
