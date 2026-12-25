import { advanceConditionalPlay, awaitsConditionalBlock, conditionalPlayValues } from './conditional-play.ts';
import { markInvisibleJudged, markLandmineJudged, markScorableJudged, toJudgeUs } from './judge-core-score.ts';
import type { JudgeCoreConfig, JudgeCoreEffectSink, JudgeCoreState } from './judge-core-types.ts';
import type { TimedPlayableNote } from '../playable-notes.ts';
import { refreshJudgedZoneTimes } from './judge-core-zone.ts';
import { compareJudgedNotes } from './note-order.ts';
import { refreshPlugoutHiddenSounds } from './plugout-lane-sound.ts';
import { refreshPendingAutoLongNotes, resolveLongNoteEndSeconds } from './judge-rules.ts';

/**
 * Evaluates the KaleidBeat `#CONDITIONAL` blocks the judge has reached at `nowSec` and switches their notes
 * (`conditional-play.ts`). A woken note takes its place among the notes left to judge again. The presses that waited for
 * the blocks are judged last, so no condition counts a press its own branch decides.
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
  judgeWaitingInputs(state, emit);
}

/** Judges the inputs that waited for a block, in the order they happened. Each may wait again, for the next one. */
function judgeWaitingInputs(state: JudgeCoreState, emit: JudgeCoreEffectSink): void {
  if (state.waitingInputs.length === 0) return;
  const waiting = state.waitingInputs;
  state.waitingInputs = [];
  for (const input of waiting) input.judge(emit);
}

/**
 * Judges the inputs still waiting when the play is aborted. The blocks ahead pick no branch, so the notes in play stand,
 * as in a re-judged replay of the play.
 */
export function abandonConditionalBlocks(state: JudgeCoreState, emit: JudgeCoreEffectSink): void {
  const { conditional } = state.config;
  if (conditional === undefined || state.waitingInputs.length === 0) return;
  state.conditionalCursor = conditional.blocks.length;
  Object.assign(state, readEmptyPoorNotes(state.config, state.conditionalCursor));
  judgeWaitingInputs(state, emit);
}

/** The lanes' reference notes for an empty POOR: those in play, and those a block from `cursor` on decides. */
export function readEmptyPoorNotes(
  { conditional, scorableNotes }: Pick<JudgeCoreConfig, 'conditional' | 'scorableNotes'>,
  cursor: number,
): Pick<JudgeCoreState, 'scorableNoteSecondsByChannel' | 'undecidedNotesByChannel'> {
  const inPlay = new Map<string, number[]>();
  const undecided = new Map<string, TimedPlayableNote[]>();
  const add = <T>(byChannel: Map<string, T[]>, channel: string, entry: T): void => {
    const lane = byChannel.get(channel);
    if (lane === undefined) byChannel.set(channel, [entry]);
    else lane.push(entry);
  };
  for (const note of scorableNotes) {
    // A judged FREE ZONE's note is no reference for an empty POOR: no press is judged against it.
    if (note.zone !== undefined) continue;
    if (awaitsConditionalBlock(conditional, cursor, note)) add(undecided, note.channel, note);
    // The notes a block already evaluated left out are not on the lane.
    else if (note.conditionalHidden !== true) add(inPlay, note.channel, note.seconds);
  }
  return { scorableNoteSecondsByChannel: inPlay, undecidedNotesByChannel: undecided };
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
  Object.assign(state, readEmptyPoorNotes(state.config, state.conditionalCursor));
  refreshJudgedZoneTimes(state);
}
