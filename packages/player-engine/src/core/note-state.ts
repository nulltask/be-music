import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';

/*
 * A note of a chart is one object, but a judged FREE ZONE is two: the note of its column, which a chart lists and draws
 * from the zone's start to its end, and the note it is judged as (`linkJudgedZones`), which alone tells whether the zone
 * is judged and in play. The column's note has the same fields, which nothing keeps up to date. So whoever needs both
 * where a note lies and what the play made of it takes the pair from here, whose `note` has no such fields to read.
 */

type ChartNote = TimedPlayableNote | TimedLandmineNote;

/** The fields of a note a judge writes. */
type StateField = 'judged' | 'conditionalHidden' | 'missDeltaMs' | 'missIsBad';

type WithoutState<Note> = Note extends unknown ? Omit<Note, StateField> : never;

export type PlacedPlayableNote = WithoutState<TimedPlayableNote>;

/** A note as the chart has it: what it is and where it lies, but not what the play made of it. */
export type PlacedNote = WithoutState<ChartNote>;

export interface NoteWithState {
  /** The note as the chart has it: of a judged FREE ZONE, its column's. */
  readonly note: PlacedNote;
  /** The note the judge judges, which tells whether `note` is judged and in play. */
  readonly state: ChartNote;
}

/** Pairs a judged note with the note the chart has for it. */
export function withPlacedNote(state: TimedPlayableNote): NoteWithState & {
  readonly note: PlacedPlayableNote;
  readonly state: TimedPlayableNote;
} {
  return { note: state.zone?.column ?? state, state };
}

/** Returns what pairs a note of a chart with the one that has its state. `scorableNotes` are the chart's judged notes. */
export function createNoteStateReader(scorableNotes: readonly TimedPlayableNote[]): (note: ChartNote) => NoteWithState {
  const judgedAs = new Map<ChartNote, TimedPlayableNote>();
  for (const note of scorableNotes) if (note.zone !== undefined) judgedAs.set(note.zone.column, note);
  return (note) => ({ note, state: judgedAs.get(note) ?? note });
}
