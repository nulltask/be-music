import type { ReplayRulesetResult } from './format.ts';

/**
 * How many judgments the play of `result` had to make: its `noteCount`, or on a chart with `#CONDITIONAL` blocks the
 * notes of the branches it took (`playedNoteCount`). An older result without the field made as many as it hit when it is
 * a full combo by its own verdict; another one can only be measured against its note count.
 */
export function resolveResultPlayedNoteCount(
  result: Pick<ReplayRulesetResult, 'judge' | 'noteCount' | 'fullCombo' | 'playedNoteCount'>,
): number {
  if (result.playedNoteCount !== undefined) return result.playedNoteCount;
  if (result.fullCombo !== true) return result.noteCount;
  return result.judge.pgreat + result.judge.great + result.judge.good;
}
