import type { BestRecord } from '@be-music/player-engine/records';
import { clearLampOrder } from '@be-music/player-engine/ruleset';
import type { LibraryChart, LibraryFolder } from './entries.ts';

/*
 * The charts whose best record is just short of the next goal: what the built-in select screen lists under Challenge,
 * Almost there. Only the goals a best record can measure are here. It keeps no final gauge, so how close a play came to
 * a better clear lamp is known for FULL COMBO alone, by its BP.
 */

/** The ranks worth closing in on, lowest first, by the ninths of the highest EX score they start at. */
const GOAL_RANK_NINTHS = [6, 7, 8] as const;

/** How far below a rank's first EX score a best still counts as near, as a share of the highest EX score. */
export const NEAR_RANK_SHARE = 0.02;

/** The most BP a best may have and still count as near a FULL COMBO. */
export const NEAR_FULL_COMBO_BP = 5;

/** The names of the folders {@link nearGoalFolders} lists. */
export interface NearGoalLabels {
  readonly nearRank: string;
  readonly nearFullCombo: string;
}

/**
 * How far `record` is below the next rank (A, AA or AAA), as a share of the chart's highest EX score; `undefined` when
 * that is more than {@link NEAR_RANK_SHARE}, the rank is AAA already, or the chart's notes are unknown.
 */
export function nearRankGap(record: BestRecord, totalNotes: number): number | undefined {
  const { exScore } = record;
  if (exScore === undefined || totalNotes <= 0) return undefined;
  const highest = totalNotes * 2;
  // The lowest of the goals the score has not reached.
  const next = GOAL_RANK_NINTHS.find((ninths) => exScore * 9 < highest * ninths);
  if (next === undefined) return undefined;
  const gap = (Math.ceil((highest * next) / 9) - exScore) / highest;
  return gap <= NEAR_RANK_SHARE ? gap : undefined;
}

/**
 * The BP between `record` and a FULL COMBO; `undefined` when that is more than {@link NEAR_FULL_COMBO_BP}, or the lamp
 * is FULL COMBO or better.
 */
export function nearFullComboGap(record: BestRecord): number | undefined {
  const { missCount, lamp } = record;
  if (missCount === undefined || missCount > NEAR_FULL_COMBO_BP) return undefined;
  return clearLampOrder(lamp) >= clearLampOrder('FULL_COMBO') ? undefined : missCount;
}

/** A folder per goal, each listing the charts near it, the nearest first; a chart near both is in both. */
export function nearGoalFolders(
  charts: readonly LibraryChart[],
  recordOf: ((chart: LibraryChart) => BestRecord | undefined) | undefined,
  labels: NearGoalLabels,
): LibraryFolder[] {
  const nearRank: { chart: LibraryChart; gap: number }[] = [];
  const nearFullCombo: { chart: LibraryChart; gap: number }[] = [];
  for (const chart of charts) {
    const record = recordOf?.(chart);
    if (record === undefined || record.lamp === 'NO_PLAY') continue;
    const rank = nearRankGap(record, chart.totalNotes);
    if (rank !== undefined) nearRank.push({ chart, gap: rank });
    const combo = nearFullComboGap(record);
    if (combo !== undefined) nearFullCombo.push({ chart, gap: combo });
  }
  const folder = (label: string, near: typeof nearRank): LibraryFolder => ({
    label,
    ordered: true,
    charts: near.sort((a, b) => a.gap - b.gap).map(({ chart }) => chart),
  });
  return [folder(labels.nearRank, nearRank), folder(labels.nearFullCombo, nearFullCombo)];
}
