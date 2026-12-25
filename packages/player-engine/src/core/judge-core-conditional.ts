import {
  advanceConditionalPlay,
  awaitsConditionalBlock,
  conditionalClock,
  conditionalPlayValues,
  nextConditionalSeconds,
} from './conditional-play.ts';
import { toJudgeUs } from './judge-core-score.ts';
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
  const { conditional } = config;
  if (conditional === undefined || state.conditionalCursor >= conditional.blocks.length) return;
  const cursor = state.conditionalCursor;
  state.conditionalCursor = advanceConditionalPlay(conditional, config, cursor, nowSec, () =>
    conditionalPlayValues(conditional, state.summary, state.scoreTracker.combo, state.scoreTracker.maxCombo),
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

/**
 * The lanes' reference notes for an empty POOR: those in play, and those a block from `cursor` on decides, whether by
 * its branch or by the tempo that moves them.
 */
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
  const movedFromSeconds =
    conditionalClock(conditional)?.rebuildTiming === undefined
      ? undefined
      : nextConditionalSeconds(conditional, cursor);
  for (const note of scorableNotes) {
    // A judged FREE ZONE's note is no reference for an empty POOR: no press is judged against it.
    if (note.zone !== undefined) continue;
    if (awaitsConditionalBlock(conditional, cursor, note)) add(undecided, note.channel, note);
    // The notes a block already evaluated left out are not on the lane.
    else if (note.conditionalHidden === true) continue;
    else if (movedFromSeconds !== undefined && toJudgeUs(note.seconds) >= toJudgeUs(movedFromSeconds))
      add(undecided, note.channel, note);
    else add(inPlay, note.channel, note.seconds);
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
