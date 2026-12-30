import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';
import { isReplayNotePlayed } from './conditional-blocks.ts';
import type { BeMusicReplay } from './format.ts';
import { isTwoPlayerReplay } from './modifiers.ts';
import { createReplayJudgeNotes, type ReplayJudgeNotes } from './replay-judge-notes.ts';
import { judgePlayedNotes, replayForPlayer } from './simulate.ts';

/**
 * What the `#CONDITIONAL` blocks of a replay did to its notes against the notes it was played with
 * (`chart-verification.ts`). Re-judging starts from the notes as the play first laid them out and changes them block by
 * block, while the play document is compared with `chart.notes`. Judged as it was played, a genuine replay ends on those.
 */
export function findNoteTheBlocksDoNotGive(replay: BeMusicReplay): string | undefined {
  const { chart, play } = replay;
  const { conditionalBlocks: blocks } = chart;
  if (blocks === undefined || chart.arrangedNotes?.changesRecorded !== true) return undefined;
  for (const player of isTwoPlayerReplay(play) ? ([1, 2] as const) : [undefined]) {
    const { chart: own } = replayForPlayer(replay, player);
    const listed = createReplayJudgeNotes({
      notes: own.notes.filter((note) => isReplayNotePlayed(note, blocks)),
      lnMode: own.lnMode,
    });
    const unmatched = new Map<string, number>();
    for (const note of listInPlay(listed)) unmatched.set(note, (unmatched.get(note) ?? 0) + 1);
    for (const note of listInPlay(judgePlayedNotes(replay, player))) {
      const left = unmatched.get(note) ?? 0;
      if (left === 0) return `the blocks leave ${note}, which is not among the notes`;
      if (left === 1) unmatched.delete(note);
      else unmatched.set(note, left - 1);
    }
    const [missing] = unmatched.keys();
    if (missing !== undefined) return `the blocks do not leave ${missing}`;
  }
  return undefined;
}

/** What a judgment depends on in each note in play. */
function listInPlay({ noteOf, scorableNotes }: ReplayJudgeNotes): string[] {
  /** A judged FREE ZONE is in play as the note it is judged as, not as its column's. */
  const zoneNotes = new Map<TimedPlayableNote | TimedLandmineNote, TimedPlayableNote>();
  for (const note of scorableNotes) if (note.zone !== undefined) zoneNotes.set(note.zone.column, note);
  return [...noteOf.values()]
    .filter((note) => (zoneNotes.get(note) ?? note).conditionalHidden !== true)
    .map((note) => describeNote(note));
}

function describeNote(note: TimedPlayableNote | TimedLandmineNote): string {
  const at = `lane ${note.channel} at ${toMicroseconds(note.seconds)} us`;
  if ('mine' in note)
    return note.potion === true ? `a potion of ${note.recovery}, ${at}` : `a mine of ${note.damage}, ${at}`;
  const kind = note.judgedZone === true ? 'a zone' : note.zoneInner === true ? 'a note of a zone' : 'a note';
  // A tail that a block took back to its head leaves a tap.
  if (note.endSeconds === undefined || note.endSeconds <= note.seconds) return `${kind}, ${at}`;
  return `${kind}, ${at} to ${toMicroseconds(note.endSeconds)} us (${note.longNoteMode ?? 'no mode'})`;
}

function toMicroseconds(seconds: number): number {
  return Math.round(seconds * 1e6);
}
