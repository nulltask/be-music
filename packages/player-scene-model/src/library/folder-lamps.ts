import { CLEAR_LAMPS, type ClearLamp } from '@be-music/player-engine/ruleset';
import { canStartChart, type LibraryChart, type LibraryFolder } from './entries.ts';

/** How many of a folder's charts the player holds each clear lamp on ({@link countFolderLamps}). */
export interface FolderLampCounts {
  /** The charts in the folder and the folders inside it, each counted once. */
  readonly total: number;
  /** Those that can be played ({@link isPlayableListing}): the lamps add up to this. */
  readonly playable: number;
  /** The playable charts by the player's best lamp on them, worst lamp first; `NO_PLAY` for the ones never played. */
  readonly lamps: Readonly<Record<ClearLamp, number>>;
}

/**
 * Whether a listed chart can be played: at once ({@link canStartChart}), or once the player picks the Registry release
 * that delivers it.
 */
export function isPlayableListing(chart: Pick<LibraryChart, 'availability'>): boolean {
  return canStartChart(chart) || chart.availability === 'candidates';
}

/**
 * Counts the charts of `folder`, and of the folders inside it, by the player's best lamp (`lampOf`). A chart that cannot
 * be played, such as one a difficulty table names and the library lacks, counts in the total only. `undefined` for a
 * folder that lists no chart.
 */
export function countFolderLamps(
  folder: Pick<LibraryFolder, 'charts' | 'folders'>,
  lampOf: (chart: LibraryChart) => ClearLamp | undefined,
): FolderLampCounts | undefined {
  const lamps = Object.fromEntries(CLEAR_LAMPS.map((lamp) => [lamp, 0])) as Record<ClearLamp, number>;
  const seen = new Set<string>();
  let playable = 0;
  const count = ({ charts, folders }: Pick<LibraryFolder, 'charts' | 'folders'>): void => {
    for (const chart of charts) {
      if (seen.has(chart.id)) continue;
      seen.add(chart.id);
      if (!isPlayableListing(chart)) continue;
      playable += 1;
      lamps[lampOf(chart) ?? 'NO_PLAY'] += 1;
    }
    for (const inner of folders ?? []) count(inner);
  };
  count(folder);
  return seen.size === 0 ? undefined : { total: seen.size, playable, lamps };
}
