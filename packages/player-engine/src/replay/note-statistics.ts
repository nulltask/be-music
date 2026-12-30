import type { LongNoteMode } from '@be-music/chart-model';
import {
  countBaseNotes,
  countJudgmentUnits,
  createEmptyRulesetNoteCounts,
  type RulesetNoteTally,
} from '../ruleset/facts.ts';
import { listReplayNotesPlayed } from './conditional-blocks.ts';
import { isReplayDefaultNote, type BeMusicReplay, type ReplayNote } from './format.ts';

/** One count of a play's notes: how many of each kind, the note objects, and the judgments they yield. */
export interface NoteStatistics {
  kinds: RulesetNoteTally;
  /** Note objects: a long note counts once, whatever its kind. */
  notes: number;
  /** Judgments: a CN and an HCN count twice, at the head and the tail. */
  judgmentUnits: number;
}

/**
 * What a replay's chart holds, counted three ways that must not be mixed. None depends on a ruleset: the theoretical
 * EX-SCORE of any of them is twice the judgment units, and a ruleset's own count (`RulesetConfig.noteCount`) differs from
 * `effective` only where it leaves notes out (AUTO SCRATCH).
 */
export interface ReplayNoteStatistics {
  /** The chart as charted and arranged, before the Long Note Override, with its `#DEFAULT` branches. */
  chart: NoteStatistics;
  /** The chart the play ran on: after the Long Note Override, with its `#DEFAULT` branches. */
  effective: NoteStatistics;
  /** The notes the play had to play: as {@link effective}, with the branches its `#CONDITIONAL` blocks took. */
  played: NoteStatistics;
}

export function resolveReplayNoteStatistics(replay: BeMusicReplay): ReplayNoteStatistics {
  const { chart } = replay;
  const blocks = chart.conditionalBlocks;
  const scored = chart.notes.filter(
    (note) => note.zoneInner !== true && (note.type === 'normal' || note.type === 'long' || note.zone === true),
  );
  const playedMode = (note: ReplayNote): LongNoteMode => note.lnMode ?? chart.lnMode;
  const charted = scored.filter((note) => isReplayDefaultNote(note, blocks));
  return {
    chart: countNotes(charted, (note) => note.sourceLNMode ?? playedMode(note)),
    effective: countNotes(charted, playedMode),
    played: countNotes(listReplayNotesPlayed({ notes: scored, conditionalBlocks: blocks }), playedMode),
  };
}

function countNotes(notes: readonly ReplayNote[], modeOf: (note: ReplayNote) => LongNoteMode): NoteStatistics {
  const kinds = createEmptyRulesetNoteCounts();
  for (const note of notes) {
    if (note.type === 'long' && note.zone !== true) kinds.long[modeOf(note)] += 1;
    else kinds.normal += 1;
  }
  return { kinds, notes: countBaseNotes(kinds), judgmentUnits: countJudgmentUnits(kinds) };
}
