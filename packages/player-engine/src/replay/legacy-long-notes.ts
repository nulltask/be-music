/**
 * Replays recorded before long notes kept their kind under every ruleset (ADR 0063).
 *
 * Those plays were judged with the ruleset converting the chart's long notes: LR2 played each as an LN, and
 * That-Which-Must-Not-Be-Named and plugout as a CN or HCN. A replay without `play.longNoteSemantics` is judged as it was
 * played: its notes are read through the conversion below before anything else sees them. Only a recorded play comes here;
 * there is no such choice for a new one.
 */
import type { LongNoteMode } from '@be-music/chart-model';
import type { RulesetId } from '../ruleset/definitions.ts';
import { hasHellChargeTicks, longNoteJudgmentUnits } from '../ruleset/long-note.ts';
import type { BeMusicReplay, ReplayNote } from './format.ts';

/**
 * The revision of the long-note semantics a replay is recorded with (`play.longNoteSemantics`): `1`, where a note is
 * judged by the mode its chart (or the Long Note Override) gives it under every ruleset. Absent before it.
 */
export const LONG_NOTE_SEMANTICS = 1;

/** Whether the replay's notes are judged by their own modes, not by a conversion its ruleset made. */
export function hasNativeLongNotes(replay: { play: Pick<BeMusicReplay['play'], 'longNoteSemantics'> }): boolean {
  return replay.play.longNoteSemantics !== undefined;
}

/** The mode `ruleset` played a long note of `mode` in before {@link LONG_NOTE_SEMANTICS}. Applying it twice changes nothing. */
export function legacyLongNoteMode(ruleset: RulesetId, mode: LongNoteMode): LongNoteMode {
  if (ruleset === 'beatoraja') return mode;
  if (ruleset === 'lr2') return 1;
  return hasHellChargeTicks(mode) ? 3 : 2;
}

/**
 * `replay` with the long-note modes `ruleset` judges it by: the replay itself when it records its notes' own modes, else
 * a copy with the modes the ruleset played them in. The recorded replay is never changed.
 */
export function withJudgedLongNotes(replay: BeMusicReplay, ruleset: RulesetId): BeMusicReplay {
  if (ruleset === 'beatoraja' || hasNativeLongNotes(replay)) return replay;
  const { chart } = replay;
  const playedMode = (note: ReplayNote): LongNoteMode | undefined => {
    if (note.type !== 'long') return undefined;
    const mode = note.lnMode ?? chart.lnMode;
    const played = legacyLongNoteMode(ruleset, mode);
    return played === mode ? undefined : played;
  };
  if (!chart.notes.some((note) => playedMode(note) !== undefined)) return replay;
  const notes = chart.notes.map((note) => {
    const lnMode = playedMode(note);
    return lnMode === undefined ? note : { ...note, lnMode };
  });
  return { ...replay, chart: { ...chart, notes } };
}

/**
 * Whether an old replay's result under `ruleset` has another scoring structure than a play recorded today: a note that
 * yields another number of judgments, or ticks where it did not. Such a result cannot be compared with new ones.
 */
export function hasLegacyLongNoteStructure(replay: BeMusicReplay, ruleset: RulesetId): boolean {
  const judged = withJudgedLongNotes(replay, ruleset);
  if (judged === replay) return false;
  return judged.chart.notes.some((note, index) => {
    if (note.lnMode === undefined) return false;
    const recorded = replay.chart.notes[index]!.lnMode ?? replay.chart.lnMode;
    return (
      longNoteJudgmentUnits(note.lnMode) !== longNoteJudgmentUnits(recorded) ||
      hasHellChargeTicks(note.lnMode) !== hasHellChargeTicks(recorded)
    );
  });
}
