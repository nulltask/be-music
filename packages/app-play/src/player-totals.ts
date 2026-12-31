// The player's totals over every play on this device: how many plays, clears and fails, the judgments, the combo carried
// from play to play and the time played. The skins' player readouts (LR2 numbers 30-39, beatoraja's 17-19, 30-37 and 333)
// read them. How a play adds to them is `@be-music/player-engine/records`.

import { resolveResultJudgments } from '@be-music/player-engine/ruleset';
import {
  addPlayToTotals,
  EMPTY_PLAYER_TOTALS,
  resolvePlayComboRuns,
  type PlayerTotals,
  type RecordJudgments,
} from '@be-music/player-engine/records';
import type { PlayResult } from '@be-music/player-scene-model';
import { LOCAL_STORAGE } from './player-storage.ts';

/** `localStorage` key of the totals. */
export const PLAYER_TOTALS_STORAGE_KEY = 'be-music.player-totals';
/**
 * The stored totals' revision. `0` while the shape is still being defined: it may change incompatibly without the number
 * moving. Any other stamp is unreadable, and so is an absent store: both read as nothing played yet.
 */
const STORAGE_VERSION = LOCAL_STORAGE[PLAYER_TOTALS_STORAGE_KEY].document.version;

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/** Reads stored totals. A malformed count reads 0, and anything unreadable as nothing played. */
export function parsePlayerTotals(raw: string | null | undefined): PlayerTotals {
  if (!raw) return EMPTY_PLAYER_TOTALS;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return EMPTY_PLAYER_TOTALS;
  }
  if (typeof parsed !== 'object' || parsed === null) return EMPTY_PLAYER_TOTALS;
  const { version, totals } = parsed as { version?: unknown; totals?: unknown };
  if (version !== STORAGE_VERSION || typeof totals !== 'object' || totals === null) return EMPTY_PLAYER_TOTALS;
  const stored = totals as Record<string, unknown>;
  const count = (value: unknown): number => (isCount(value) ? value : 0);
  const judgments = (typeof stored.judgments === 'object' ? (stored.judgments ?? {}) : {}) as Record<string, unknown>;
  return {
    plays: count(stored.plays),
    clears: count(stored.clears),
    fails: count(stored.fails),
    judgments: {
      perfect: count(judgments.perfect),
      great: count(judgments.great),
      good: count(judgments.good),
      bad: count(judgments.bad),
      poor: count(judgments.poor),
      emptyPoor: count(judgments.emptyPoor),
    },
    combo: count(stored.combo),
    maxCombo: count(stored.maxCombo),
    playSeconds: count(stored.playSeconds),
  };
}

/** Serializes totals as `{ version: 0, totals }`. */
export function serializePlayerTotals(totals: PlayerTotals): string {
  return JSON.stringify({ version: STORAGE_VERSION, totals });
}

/** How a play counts in the totals: as a play, or as a stage of a course, which counts as one play when it ends. */
export type TotaledPlayKind = 'play' | 'course-stage';

/** What {@link addResultToTotals} reads of a play's result. */
export type TotaledPlayResult = Pick<
  PlayResult,
  'score' | 'judgedPoor' | 'judgments' | 'cleared' | 'playSeconds' | 'secondPlayer'
>;

/**
 * Adds a play's result to the totals. A two-player play counts as one play, cleared when either player did, with both
 * players' judgments (OpenLR2 `SaveResult` and `ApplyJudgeNote`).
 */
export function addResultToTotals(
  totals: PlayerTotals,
  result: TotaledPlayResult,
  kind: TotaledPlayKind = 'play',
): PlayerTotals {
  const sides = result.secondPlayer === undefined ? [result] : [result, result.secondPlayer];
  const judged = sides
    .flatMap((side) => side.judgments ?? [])
    .sort((left, right) => left.seconds - right.seconds)
    .map(({ judge }) => judge);
  let next = totals;
  sides.forEach((side, index) => {
    next = addPlayToTotals(next, {
      judgments: judgmentsOf(side),
      // The combo, the time and the verdict are the play's, not each player's.
      ...(index === 0
        ? {
            combos: resolvePlayComboRuns(judged),
            playSeconds: result.playSeconds,
            ...(kind === 'play' ? { cleared: sides.some(({ cleared }) => cleared) } : {}),
          }
        : {}),
    });
  });
  return next;
}

function judgmentsOf(result: Pick<PlayResult, 'score' | 'judgedPoor'>): RecordJudgments {
  const { perfect, great, good, bad, poor, emptyPoor } = resolveResultJudgments(result);
  return { perfect, great, good, bad, poor, emptyPoor };
}
