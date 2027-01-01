import type { BMSConditionalBlock } from '@be-music/chart-source';
import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';
import { resolveConditionalBranches } from './conditional-branches.ts';
import type { LaidOutNotes } from './note-lists.ts';
import { inBeatOrder, orderBySeconds } from './note-order.ts';
import { createNoteStateReader } from './note-state.ts';

/**
 * The notes a play has in play, for whoever draws or counts them.
 *
 * A prepared chart holds the notes of every `#CONDITIONAL` branch, because the judge brings a branch in and takes one
 * out as the blocks pick. Outside the engine nobody has a use for the others, so a list handed out holds none of them,
 * and its type keeps the lists that do (`TimedPlayableNote[]`) from being passed in its place.
 */

/** A note or mine without the mark of a branch that is not in play. */
type InPlay<Note> = Omit<Note, 'conditionalHidden'> & { readonly conditionalHidden?: never };

export type NoteInPlay = InPlay<TimedPlayableNote>;
export type MineInPlay = InPlay<TimedLandmineNote>;

/** What the notes and mines of the lists below are: the objects the engine judges, not copies of them. */
export interface NotesInPlay {
  /** The notes of the play, by time. */
  readonly notes: NoteInPlay[];
  /** The notes the lanes draw, by beat: `notes`, the dummy notes and a PRACTICE loop's next round. */
  readonly drawNotes: NoteInPlay[];
  /** The mines the lanes draw, by beat. */
  readonly mineNotes: MineInPlay[];
  /** The invisible objects, by beat. */
  readonly invisibleNotes: NoteInPlay[];
}

/** The lists of a prepared chart that {@link listNotesInPlay} reads. */
export interface NotesOfEveryBranch {
  /** The notes the judge judges, which tell whether a judged FREE ZONE among the others is in play. */
  readonly scorableNotes: readonly TimedPlayableNote[];
  readonly notes: readonly TimedPlayableNote[];
  readonly renderNotes: readonly TimedPlayableNote[];
  readonly renderLandmineNotes: readonly TimedLandmineNote[];
  readonly renderInvisibleNotes: readonly TimedPlayableNote[];
}

export function isNoteInPlay(note: TimedPlayableNote): note is NoteInPlay;
export function isNoteInPlay(note: TimedLandmineNote): note is MineInPlay;
export function isNoteInPlay(note: TimedPlayableNote | TimedLandmineNote): boolean {
  return note.conditionalHidden !== true;
}

/**
 * The notes of `chart` in play now, in arrays of their own. A `#CONDITIONAL` block that picks, and a seek, change which
 * notes those are and where they stand, so list them again then: `PreparedPlaybackChartData.onConditionalTimeline`
 * tells a host when.
 */
export function listNotesInPlay(chart: NotesOfEveryBranch): NotesInPlay {
  const stateOf = createNoteStateReader(chart.scorableNotes);
  const listInPlay = (list: readonly TimedPlayableNote[]): NoteInPlay[] =>
    list.filter((note): note is NoteInPlay => stateOf(note).state.conditionalHidden !== true);
  const notes = listInPlay(chart.notes);
  orderBySeconds(notes);
  return {
    notes,
    // One array where the two hold the same notes in the same order, as the prepared chart has it.
    drawNotes: inBeatOrder(chart.renderNotes === chart.notes ? notes : listInPlay(chart.renderNotes)),
    mineNotes: inBeatOrder(chart.renderLandmineNotes.filter((note) => isNoteInPlay(note))),
    invisibleNotes: inBeatOrder(chart.renderInvisibleNotes.filter((note) => isNoteInPlay(note))),
  };
}

/**
 * Marks the notes of the branches a play does not start on, as the judge has them when it starts
 * (`resetConditionalPlay`): what reads a prepared chart before then sees the notes the play starts with. It takes the
 * laid-out lists, as the judged FREE ZONEs are still to be made of them, and marks none judged, as no judge reads them yet.
 */
export function hideDormantBranches(blocks: readonly BMSConditionalBlock[] | undefined, laidOut: LaidOutNotes): void {
  if (blocks === undefined || blocks.length === 0) return;
  const branches = resolveConditionalBranches(blocks);
  for (const list of Object.values(laidOut)) {
    for (const note of list ?? []) {
      const tag = note.event.prepared?.conditional;
      if (tag !== undefined && branches[tag.block] !== tag.branch) note.conditionalHidden = true;
    }
  }
}
