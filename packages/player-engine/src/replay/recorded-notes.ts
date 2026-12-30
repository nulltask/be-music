import { createNoteStateReader, type NoteWithState } from '../core/note-state.ts';
import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';
import type { ReplayNote } from './format.ts';

type ChartNote = TimedPlayableNote | TimedLandmineNote;

/** A note of a play whose `#CONDITIONAL` branches can change what the replay says of it. */
export interface RecordedNote extends NoteWithState {
  /** What the replay says of it. */
  readonly entry: ReplayNote;
}

/** The notes the choices of a play can change, in the order the recorder wrote them. */
export interface RecordedNotes extends Iterable<RecordedNote> {
  /** What the replay says of `note`, also when it is the note a judged FREE ZONE is judged as. */
  readonly entryOf: (note: ChartNote) => ReplayNote | undefined;
}

export interface RecordedNotesBuilder extends RecordedNotes {
  readonly add: (note: ChartNote, entry: ReplayNote) => void;
}

/** Collects the notes of a play for its recorder. `scorableNotes` are the ones it judges. */
export function createRecordedNotes(scorableNotes: readonly TimedPlayableNote[]): RecordedNotesBuilder {
  const withState = createNoteStateReader(scorableNotes);
  const notes: RecordedNote[] = [];
  const entries = new Map<ChartNote, ReplayNote>();
  return {
    add: (note, entry) => {
      const pair = withState(note);
      notes.push({ ...pair, entry });
      entries.set(note, entry).set(pair.state, entry);
    },
    entryOf: (note) => entries.get(note),
    [Symbol.iterator]: () => notes[Symbol.iterator](),
  };
}
