import { advanceConditionalPlay, conditionalPlayValues, isConditionalBlockAhead } from './conditional-play.ts';
import { markInvisibleJudged, markLandmineJudged, markScorableJudged, toJudgeUs } from './judge-core-score.ts';
import type { JudgeCoreEffectSink, JudgeCoreState } from './judge-core-types.ts';
import { refreshJudgedZoneTimes } from './judge-core-zone.ts';
import { compareJudgedNotes } from './note-order.ts';
import { refreshPlugoutHiddenSounds } from './plugout-lane-sound.ts';
import { refreshPendingAutoLongNotes, resolveLongNoteEndSeconds } from './judge-rules.ts';

/**
 * Evaluates the KaleidBeat `#CONDITIONAL` blocks the judge has reached at `nowSec` and switches their notes
 * (`conditional-play.ts`). A woken note takes its place among the notes left to judge again. The presses that waited for the blocks are judged last, so no
 * condition counts a press its own branch decides.
 */
export function advanceJudgeConditionalBlocks(state: JudgeCoreState, nowSec: number, emit: JudgeCoreEffectSink): void {
  const { config } = state;
  const conditional = config.conditional;
  if (conditional === undefined || state.conditionalCursor >= conditional.blocks.length) return;
  const cursor = state.conditionalCursor;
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
  if (state.conditionalCursor === cursor) return;
  refreshNoteTimes(state);
  // The cursors skipped the woken notes while they were judged, and a branch's tempo can change the order of the notes.
  // They only save time: from the start they pass the judged notes again.
  state.autoScratchNotes.sort(compareJudgedNotes);
  state.scorableMissCursor = 0;
  state.autoScratchCursor = 0;
  state.landmineExpireCursor = 0;
  state.invisibleExpireCursor = 0;
  refreshPlugoutHiddenSounds(state);
  if (state.waitingInputs.length === 0) return;
  // Each may wait again, for the next block.
  const waiting = state.waitingInputs;
  state.waitingInputs = [];
  for (const input of waiting) input.judge(emit);
}

/**
 * Reads again the note times the state holds copies of, after a block picked its notes and perhaps their tempo: the
 * tails of the long notes being held, the lanes' reference notes for an empty POOR, and the judged FREE ZONEs.
 */
function refreshNoteTimes(state: JudgeCoreState): void {
  for (const hold of state.activeLongNotes.values())
    hold.endSeconds = resolveLongNoteEndSeconds(hold.note) ?? hold.endSeconds;
  for (const first of state.hcnPassing.values()) {
    for (let passing: typeof first | undefined = first; passing !== undefined; passing = passing.next) {
      const endSeconds = resolveLongNoteEndSeconds(passing.note);
      if (endSeconds !== undefined) passing.endUs = toJudgeUs(endSeconds);
    }
  }
  refreshPendingAutoLongNotes(state.pendingAutoScratchLongNotes);
  for (const times of state.scorableNoteSecondsByChannel.values()) times.length = 0;
  const { conditional, scorableNotes } = state.config;
  for (const note of scorableNotes) {
    if (note.zone !== undefined) continue;
    // The notes a block already evaluated left out are not on the lane. A later block can still pick any of its own.
    const block = note.event.conditional?.block;
    if (
      note.conditionalHidden &&
      conditional !== undefined &&
      block !== undefined &&
      !isConditionalBlockAhead(conditional, state.conditionalCursor, block)
    )
      continue;
    state.scorableNoteSecondsByChannel.get(note.channel)?.push(note.seconds);
  }
  refreshJudgedZoneTimes(state);
}
