import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';

/*
 * A note of a chart is one object, but a judged FREE ZONE is two: the note of its column, which a chart lists and draws
 * from the zone's start to its end, and the note it is judged as (`linkJudgedZones`), which alone tells whether the zone
 * is judged and in play. The column's note has the same fields, which nothing keeps up to date. So whoever needs both
 * where a note lies and what the play made of it takes the pair from here, whose `note` has no such fields to read.
 */

type ChartNote = TimedPlayableNote | TimedLandmineNote;

type NoteField = keyof TimedPlayableNote | keyof TimedLandmineNote;

type FieldRole =
  /** The chart's own: a play leaves it as it was laid out. */
  | 'laid out'
  /** Where the note lies. A `#CONDITIONAL` branch with a clock of its own moves it, and a new start puts it back. */
  | 'place'
  /** What the play marks on the note: {@link MARKS_AT_START} tells how a new start puts it back. */
  | 'mark';

/** Takes a role for every field of the notes, and compiles for no other list of fields. */
type RoleOfEveryField<Roles extends Record<NoteField, FieldRole> & Record<Exclude<keyof Roles, NoteField>, never>> =
  Roles;

type NoteFields = RoleOfEveryField<{
  event: 'laid out';
  soundEvents: 'laid out';
  endSoundEvent: 'laid out';
  chainSounds: 'laid out';
  channel: 'laid out';
  longNoteMode: 'laid out';
  sourceLongNoteMode: 'laid out';
  generatedLongNote: 'laid out';
  tailRemoved: 'laid out';
  doubled: 'laid out';
  alternate: 'laid out';
  invisible: 'laid out';
  dummy: 'laid out';
  freeZone: 'laid out';
  judgedZone: 'laid out';
  zoneInner: 'laid out';
  mine: 'laid out';
  silent: 'laid out';
  potion: 'laid out';
  recovery: 'laid out';
  damage: 'laid out';
  recordsBeat: 'laid out';
  beat: 'place';
  seconds: 'place';
  endBeat: 'place';
  endSeconds: 'place';
  judged: 'mark';
  missDeltaMs: 'mark';
  missIsBad: 'mark';
  visibleUntilBeat: 'mark';
  conditionalHidden: 'mark';
  zone: 'mark';
}>;

type FieldOf<Role extends FieldRole> = {
  [Field in NoteField]: NoteFields[Field] extends Role ? Field : never;
}[NoteField];

export type NotePlaceField = FieldOf<'place'>;
export type NoteMark = FieldOf<'mark'>;

/**
 * What each mark is when a play starts. The branches it starts on decide the ones `by branch`: whether the note is
 * hidden and which taps its zone holds, which `resetConditionalPlay` puts back.
 */
export const MARKS_AT_START: { readonly [Mark in NoteMark]: TimedPlayableNote[Mark] | 'by branch' } = {
  judged: false,
  missDeltaMs: undefined,
  missIsBad: undefined,
  visibleUntilBeat: undefined,
  conditionalHidden: 'by branch',
  zone: 'by branch',
};

const JUDGE_MARKS = (Object.keys(MARKS_AT_START) as NoteMark[]).filter((mark) => MARKS_AT_START[mark] !== 'by branch');

/** Clears what the judge marked on `note`. A mark the note does not have is not added: the notes keep their shape. */
export function clearJudgeMarks(note: ChartNote): void {
  const marks: Partial<Record<NoteMark, unknown>> = note;
  for (const mark of JUDGE_MARKS) {
    const atStart = MARKS_AT_START[mark];
    if (marks[mark] !== atStart) marks[mark] = atStart;
  }
}

/**
 * The marks a judged FREE ZONE has on the note it is judged as only. The two others tell the notes apart: how long the
 * zone stays drawn is marked on its column, and `zone` is the way from the one to the other.
 */
type StateField = Exclude<NoteMark, 'visibleUntilBeat' | 'zone'>;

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
