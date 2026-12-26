import { normalizeChannel } from '@be-music/chart-source';
import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';

/** The lists a judge walks in time order. A play with `#CONDITIONAL` blocks draws from arrays of their own. */
export interface TimeOrderedNotes {
  readonly scorableNotes: TimedPlayableNote[];
  readonly landmineNotes: TimedLandmineNote[];
  readonly invisibleNotes: TimedPlayableNote[];
  readonly dummyNotes?: TimedPlayableNote[] | undefined;
  readonly laneSoundNotes?: TimedPlayableNote[] | undefined;
}

/**
 * Puts the lists back in time order after a `#CONDITIONAL` branch moved the notes. A branch at another tempo moves its
 * own copies of the notes past the ones of the other branches, and a note judged early keeps its second.
 */
export function orderNotesByTime(notes: TimeOrderedNotes): void {
  notes.scorableNotes.sort(compareJudgedNotes);
  notes.landmineNotes.sort(compareJudgedNotes);
  notes.invisibleNotes.sort(compareJudgedNotes);
  notes.dummyNotes?.sort(compareJudgedNotes);
  notes.laneSoundNotes?.sort(compareLaneSoundNotes);
}

/** Time order and, at one instant, the order a replay lists the notes in: by lane, a long note before a tap. */
export function compareJudgedNotes(
  left: TimedPlayableNote | TimedLandmineNote,
  right: TimedPlayableNote | TimedLandmineNote,
): number {
  if (left.seconds !== right.seconds) return left.seconds - right.seconds;
  if (left.channel !== right.channel) return left.channel < right.channel ? -1 : 1;
  return Number(isLongNote(right)) - Number(isLongNote(left));
}

function isLongNote(note: TimedPlayableNote | TimedLandmineNote): boolean {
  return 'endSeconds' in note && note.endSeconds !== undefined && note.endSeconds > note.seconds;
}

/** The order an empty press looks for its lane's sound in: time, then the source lane and the sound. */
export function compareLaneSoundNotes(left: TimedPlayableNote, right: TimedPlayableNote): number {
  if (left.seconds !== right.seconds) {
    return left.seconds - right.seconds;
  }
  const leftSourceChannel = normalizeChannel(left.event.channel);
  const rightSourceChannel = normalizeChannel(right.event.channel);
  if (leftSourceChannel !== rightSourceChannel) {
    return leftSourceChannel < rightSourceChannel ? -1 : 1;
  }
  if (left.event.value !== right.event.value) {
    return left.event.value < right.event.value ? -1 : 1;
  }
  return 0;
}

/** `notes` in beat order, the order the playfield draws in: the array itself when it already is. */
export function inBeatOrder<T extends { readonly beat: number }>(notes: T[]): T[] {
  for (let index = 1; index < notes.length; index += 1) {
    if (notes[index]!.beat < notes[index - 1]!.beat) return [...notes].sort((left, right) => left.beat - right.beat);
  }
  return notes;
}
