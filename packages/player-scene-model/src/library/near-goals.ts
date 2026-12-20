import type { BestRecord } from '@be-music/player-engine/records';
import { compareClearLamps, resolveNext____Rank, type ____RankLabel } from '@be-music/player-engine/ruleset';
import type { LibraryChart, LibraryFolder } from './entries.ts';

/*
 * The charts whose best record is just short of the next goal: what the built-in select screen lists under Challenges,
 * Almost there. Only the goals a best record can measure are here. It keeps no final gauge, so how close a play came to
 * a better clear lamp is known for FULL COMBO alone, by its BP.
 */

/** How far below the next rank's first EX score a best still counts as near, as a share of the highest EX score. */
export const NEAR_RANK_SHARE = 0.01;

/** The most BP a best may have and still count as near a FULL COMBO. */
export const NEAR_FULL_COMBO_BP = 3;

/** A goal a best record is just short of, and what it is short by: `distance` is that as a share of the most allowed. */
export type NearGoal =
  | { readonly kind: 'rank'; readonly rank: ____RankLabel; readonly points: number; readonly distance: number }
  | { readonly kind: 'full-combo'; readonly bp: number; readonly distance: number };

/** The words of {@link nearGoalFolder}. */
export interface NearGoalLabels {
  readonly almostThere: string;
  /** What a chart's bar says: how many EX score points it is short of a rank, or how many BP of a FULL COMBO. */
  readonly nearRank: (rank: string, points: number) => string;
  readonly nearFullCombo: (bp: number) => string;
  /** The bar a folder lists when it has nothing to list. */
  readonly nothingListed: string;
}

/**
 * The goal `record` is just short of: the next DJ rank, else a FULL COMBO. A rank is near within
 * {@link NEAR_RANK_SHARE} of the chart's highest EX score; a FULL COMBO is near once the chart is cleared with at most
 * {@link NEAR_FULL_COMBO_BP} BP.
 */
export function nearGoalOf(record: BestRecord, totalNotes: number): NearGoal | undefined {
  const { lamp, exScore, missCount } = record;
  if (lamp === 'NO_PLAY') return undefined;
  const next = exScore === undefined ? undefined : resolveNext____Rank(exScore, totalNotes);
  if (next !== undefined) {
    const distance = next.points / (totalNotes * 2) / NEAR_RANK_SHARE;
    if (distance <= 1) return { kind: 'rank', ...next, distance };
  }
  const cleared = compareClearLamps(lamp, 'FAILED') > 0;
  if (cleared && compareClearLamps(lamp, 'FULL_COMBO') < 0 && missCount !== undefined) {
    const distance = missCount / NEAR_FULL_COMBO_BP;
    if (distance <= 1) return { kind: 'full-combo', bp: missCount, distance };
  }
  return undefined;
}

/**
 * The folder of the charts just short of a goal ({@link nearGoalOf}), each once with a note saying which, the nearest
 * first whatever the sort. `undefined` until a chart has been played; with none near, the folder says so.
 */
export function nearGoalFolder(
  charts: readonly LibraryChart[],
  recordOf: ((chart: LibraryChart) => BestRecord | undefined) | undefined,
  labels: NearGoalLabels,
): LibraryFolder | undefined {
  const near: { chart: LibraryChart; goal: NearGoal }[] = [];
  let played = false;
  for (const chart of charts) {
    const record = recordOf?.(chart);
    if (record === undefined || record.lamp === 'NO_PLAY') continue;
    played = true;
    const goal = nearGoalOf(record, chart.totalNotes);
    if (goal !== undefined) near.push({ chart, goal });
  }
  if (!played) return undefined;
  near.sort((a, b) => a.goal.distance - b.goal.distance);
  return {
    label: labels.almostThere,
    kind: 'challenge',
    ordered: true,
    emptyLabel: labels.nothingListed,
    charts: near.map(({ chart }) => chart),
    chartNotes: new Map(
      near.map(({ chart, goal }) => [
        chart.id,
        goal.kind === 'rank' ? labels.nearRank(goal.rank, goal.points) : labels.nearFullCombo(goal.bp),
      ]),
    ),
  };
}
