import type { EveryField } from '@be-music/shared-utils/core';
import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';
import type { PreparedPlaybackChartData } from './bootstrap.ts';
import { collectZoneInnerNotes } from './judged-zones.ts';
import type { TimeOrderedNotes } from './note-order.ts';

/*
 * The lists of notes a prepared chart has, and those a judge reads, with what each holds: whoever walks the notes takes
 * the lists from here. A list added to either does not compile until it says what it holds.
 */

type ChartNote = TimedPlayableNote | TimedLandmineNote;

type NoteListKind =
  /** The notes as the chart lays them out: each is in one of these lists, but for the notes made of others below. */
  | 'laid out'
  /** What the judge judges: laid-out notes and the note each judged FREE ZONE is judged as, which no other list has. */
  | 'judged'
  /** What the playfield draws: laid-out notes and the next round of a PRACTICE loop, which no other list has. */
  | 'drawn'
  /** Notes of the lists above once more, a part of them or in another order. */
  | 'repeated'
  /** Notes whose marks no play reads here: ones that only sound, or that are only counted. */
  | 'unmarked';

type NoteListField = {
  [Field in keyof PreparedPlaybackChartData]-?: NonNullable<
    PreparedPlaybackChartData[Field]
  > extends readonly ChartNote[]
    ? Field
    : never;
}[keyof PreparedPlaybackChartData];

type LaidOutList = 'notes' | 'landmineNotes' | 'invisibleNotes' | 'dummyNotes';

/** In this order: the preview of a PRACTICE loop reads the marks it does not have itself from its laid-out note. */
const NOTE_LISTS: {
  readonly [Field in NoteListField]: Field extends LaidOutList ? 'laid out' : Exclude<NoteListKind, 'laid out'>;
} = {
  notes: 'laid out',
  landmineNotes: 'laid out',
  invisibleNotes: 'laid out',
  dummyNotes: 'laid out',
  scorableNotes: 'judged',
  renderNotes: 'drawn',
  laneSoundNotes: 'repeated',
  freeZoneNotes: 'repeated',
  renderLandmineNotes: 'repeated',
  renderInvisibleNotes: 'repeated',
  shadowedNotes: 'unmarked',
  practiceSourceNotes: 'unmarked',
};

/** The laid-out lists of a chart in the making, all of them named. */
export type LaidOutNotes = EveryField<Pick<PreparedPlaybackChartData, LaidOutList>>;

/** Every list of notes `chart` has, by what it holds. */
export function listChartNotes(
  chart: Pick<PreparedPlaybackChartData, NoteListField>,
): Array<{ readonly kind: NoteListKind; readonly notes: readonly ChartNote[] }> {
  return (Object.keys(NOTE_LISTS) as NoteListField[]).map((field) => ({
    kind: NOTE_LISTS[field],
    notes: chart[field] ?? [],
  }));
}

/** A list of the judge, as the branches of a `#CONDITIONAL` block mark its notes. */
export interface JudgeNoteList {
  readonly notes: readonly ChartNote[];
  /**
   * Whether the judge judges each note by itself, so that one that is out of play counts as judged. `judged` tells of a
   * dummy note that the play has passed it, nothing of a FREE ZONE note, and of a zone's inner note that a press hit it.
   */
  readonly judges: boolean;
  /** Whether a press can mark a note ahead of its time. The play marks the others as it passes them. */
  readonly ahead: boolean;
}

/** `laneSoundNotes` is left out: it repeats notes of the others. */
export type JudgeListField = Exclude<keyof TimeOrderedNotes, 'laneSoundNotes'> | 'zoneInnerNotes';

/** The lists of the judge. */
const JUDGE_LISTS: Readonly<Record<JudgeListField, Omit<JudgeNoteList, 'notes'>>> = {
  scorableNotes: { judges: true, ahead: true },
  zoneInnerNotes: { judges: false, ahead: true },
  landmineNotes: { judges: true, ahead: true },
  invisibleNotes: { judges: true, ahead: false },
  dummyNotes: { judges: false, ahead: false },
  freeZoneNotes: { judges: false, ahead: false },
};

/**
 * Every note a `#CONDITIONAL` block can bring in or take out, by list. The column of a judged FREE ZONE is in none: the
 * note it is judged as has its marks (`note-state.ts`).
 */
export function listJudgeNotes(notes: TimeOrderedNotes): JudgeNoteList[] {
  return (Object.keys(JUDGE_LISTS) as JudgeListField[]).map((field) => ({
    ...JUDGE_LISTS[field],
    notes: field === 'zoneInnerNotes' ? collectZoneInnerNotes(notes.scorableNotes) : (notes[field] ?? []),
  }));
}
