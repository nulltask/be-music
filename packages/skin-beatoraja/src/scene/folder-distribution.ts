import { CLEAR_LAMPS } from '@be-music/player-engine/ruleset';
import type { BeatorajaDistributionKind } from '../elements/graph.ts';
import { BEATORAJA_CLEAR_INDICES } from './option-index.ts';
import type { BeatorajaSelectInput } from './select.ts';

/** The bands of a folder's rank graph: a score's 27ths of the maximum, 0 to 27. */
const RANK_BANDS = 28;

/** A chart of a folder, as its rank graph counts it: the notes and the best EX score, absent for one never played. */
export interface BeatorajaRankedChart {
  readonly notes?: number;
  readonly exScore?: number;
}

/**
 * How many of a folder's charts have each rank (`DirectoryBar.updateFolderStatus`): the best score in whole 27ths of
 * the maximum, 0 to 27, a chart without a score or notes counting as 0.
 */
export function countBeatorajaFolderRanks(charts: Iterable<BeatorajaRankedChart>): number[] {
  const ranks = Array.from({ length: RANK_BANDS }, () => 0);
  for (const { notes = 0, exScore = 0 } of charts) {
    const rank = notes > 0 ? Math.trunc((exScore * 27) / (notes * 2)) : 0;
    ranks[Math.min(RANK_BANDS - 1, Math.max(0, rank))]! += 1;
  }
  return ranks;
}

/**
 * What a distribution graph (`graph[]` with a negative `type`) counts over the focused folder's charts, the worst
 * first: the clear lamps (NO PLAY … MAX) or the ranks. `undefined`, which hides it, off a folder bar.
 */
export function resolveBeatorajaFolderDistribution(
  kind: BeatorajaDistributionKind,
  input: Pick<BeatorajaSelectInput, 'focused' | 'folderLamps' | 'folderRanks'>,
): readonly number[] | undefined {
  if (input.focused?.kind !== 'folder') return undefined;
  if (kind === 'rank') return input.folderRanks;
  const lamps = input.folderLamps?.lamps;
  if (lamps === undefined) return undefined;
  const counts = CLEAR_LAMPS.map(() => 0);
  for (const lamp of CLEAR_LAMPS) counts[BEATORAJA_CLEAR_INDICES[lamp]] = lamps[lamp];
  return counts;
}
