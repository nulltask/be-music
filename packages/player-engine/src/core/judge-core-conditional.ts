import type { TimedPlayableNote } from '../playable-notes.ts';
import { advanceConditionalPlay, conditionalPlayValues } from './conditional-play.ts';
import type { JudgeCoreConfig, JudgeCoreEffectSink, JudgeCoreState } from './judge-core-types.ts';
import { refreshJudgedZoneTimes } from './judge-core-zone.ts';
import { compareJudgedNotes } from './note-order.ts';
import { refreshPlugoutHiddenSounds } from './plugout-lane-sound.ts';
import { refreshPendingAutoLongNotes, resolveLongNoteEndSeconds } from './judge-rules.ts';
import { toMicroseconds } from '../microseconds.ts';

/**
 * Evaluates the KaleidBeat `#CONDITIONAL` blocks the judge has reached at `nowSec` and switches their notes
 * (`conditional-play.ts`). A woken note takes its place among the notes left to judge again. The presses that waited for
 * the blocks are judged last, so no condition counts a press its own branch decides.
 */
export function advanceJudgeConditionalBlocks(state: JudgeCoreState, nowSec: number, emit: JudgeCoreEffectSink): void {
  const { config } = state;
  const { conditional } = config;
  if (conditional === undefined || state.conditionalCursor >= conditional.blocks.length) return;
  const cursor = state.conditionalCursor;
  state.conditionalCursor = advanceConditionalPlay(
    conditional,
    config,
    cursor,
    nowSec,
    () => config.reversalSeconds,
    () =>
      conditionalPlayValues(
        conditional,
        config.ruleset.noteCount,
        state.summary,
        state.scoreTracker.combo,
        state.scoreTracker.maxCombo,
      ),
  );
  if (state.conditionalCursor === cursor) return;
  Object.assign(state, countRemainingNotes(config));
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

/** The notes left to judge: those not judged yet, without the ones of the branches not in play. */
export function countRemainingNotes(
  config: Pick<JudgeCoreConfig, 'scorableNotes' | 'landmineNotes' | 'invisibleNotes'>,
): Pick<JudgeCoreState, 'remainingScorableNotes' | 'remainingLandmineNotes' | 'remainingInvisibleNotes'> {
  const count = (notes: readonly { judged?: boolean }[]): number =>
    notes.reduce((left, note) => left + (note.judged === true ? 0 : 1), 0);
  return {
    remainingScorableNotes: count(config.scorableNotes),
    remainingLandmineNotes: count(config.landmineNotes),
    remainingInvisibleNotes: count(config.invisibleNotes),
  };
}

/** Judges the inputs that waited for a block, in the order they happened. Each may wait again, for the next one. */
function judgeWaitingInputs(state: JudgeCoreState, emit: JudgeCoreEffectSink): void {
  if (state.waitingInputs.length === 0) return;
  const waiting = state.waitingInputs;
  state.waitingInputs = [];
  for (const input of waiting) {
    state.judgesWaitingInput = input.closed !== true;
    input.judge(emit);
  }
  state.judgesWaitingInput = false;
}

/**
 * Judges the inputs still waiting when the play is aborted or ends on failure. The blocks ahead pick no branch, so the
 * notes in play stand, as in a re-judged replay of the play.
 */
export function abandonConditionalBlocks(state: JudgeCoreState, emit: JudgeCoreEffectSink): void {
  const { conditional } = state.config;
  if (conditional === undefined || state.waitingInputs.length === 0) return;
  state.conditionalCursor = conditional.blocks.length;
  judgeWaitingInputs(state, emit);
}

/** The lanes' reference notes for an empty POOR: the notes in play, judged or not. */
export function readEmptyPoorNotes({
  scorableNotes,
}: Pick<JudgeCoreConfig, 'scorableNotes'>): JudgeCoreState['emptyPoorNotesByChannel'] {
  const byChannel = new Map<string, TimedPlayableNote[]>();
  for (const note of scorableNotes) {
    // A judged FREE ZONE's note is no reference for an empty POOR: no press is judged against it. Nor are the notes of
    // a `#CONDITIONAL` branch not in play, which are not on the lane.
    if (note.zone !== undefined || note.conditionalHidden === true) continue;
    const lane = byChannel.get(note.channel);
    if (lane === undefined) byChannel.set(note.channel, [note]);
    else lane.push(note);
  }
  return byChannel;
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
      if (endSeconds !== undefined) passing.endUs = toMicroseconds(endSeconds);
    }
  }
  refreshPendingAutoLongNotes(state.pendingAutoScratchLongNotes);
  state.emptyPoorNotesByChannel = readEmptyPoorNotes(state.config);
  refreshJudgedZoneTimes(state);
}
