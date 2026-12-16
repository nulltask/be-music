import { advanceConditionalPlay, conditionalPlayValues } from './conditional-play.ts';
import { markInvisibleJudged, markLandmineJudged, markScorableJudged } from './judge-core-score.ts';
import type { JudgeCoreState } from './judge-core-types.ts';

/** A cursor over notes sorted by time, moved back to the first note at or after `seconds`. */
function rewindCursor(cursor: number, notes: ReadonlyArray<{ seconds: number }>, seconds: number): number {
  let next = Math.min(cursor, notes.length);
  while (next > 0 && notes[next - 1]!.seconds >= seconds) next -= 1;
  return next;
}

/**
 * Evaluates the KaleidBeat `#CONDITIONAL` blocks the judge has reached at `nowSec` and switches their notes
 * (`conditional-play.ts`). A woken note takes its place among the notes left to judge again, and the cursors that
 * skipped it while it was judged move back to it.
 */
export function advanceJudgeConditionalBlocks(state: JudgeCoreState, nowSec: number): void {
  const { config } = state;
  const conditional = config.conditional;
  if (conditional === undefined || state.conditionalCursor >= conditional.blocks.length) return;
  let wokenFrom = Infinity;
  state.conditionalCursor = advanceConditionalPlay(
    conditional,
    config,
    state.conditionalCursor,
    nowSec,
    () => conditionalPlayValues(conditional, state.summary, state.scoreTracker.combo, state.scoreTracker.maxCombo),
    {
      wake(note, list) {
        if (!note.judged) return;
        note.judged = false;
        wokenFrom = Math.min(wokenFrom, note.seconds);
        if (list === 'scorable') state.remainingScorableNotes += 1;
        else if (list === 'landmine') state.remainingLandmineNotes += 1;
        else state.remainingInvisibleNotes += 1;
      },
      retire(note, list) {
        if (list === 'scorable') markScorableJudged(state, note as Parameters<typeof markScorableJudged>[1]);
        else if (list === 'landmine') markLandmineJudged(state, note as Parameters<typeof markLandmineJudged>[1]);
        else markInvisibleJudged(state, note as Parameters<typeof markInvisibleJudged>[1]);
      },
    },
  );
  if (wokenFrom === Infinity) return;
  state.scorableMissCursor = rewindCursor(state.scorableMissCursor, config.scorableNotes, wokenFrom);
  state.autoScratchCursor = rewindCursor(state.autoScratchCursor, state.autoScratchNotes, wokenFrom);
  state.landmineExpireCursor = rewindCursor(state.landmineExpireCursor, config.landmineNotes, wokenFrom);
  state.invisibleExpireCursor = rewindCursor(state.invisibleExpireCursor, config.invisibleNotes, wokenFrom);
}
