import type { LongNoteMode } from '@be-music/chart-model';
import type { BeatorajaRules } from './beatoraja-rules.ts';
import { longNoteJudgmentUnits } from './long-note.ts';

/**
 * The chart-side inputs a ruleset needs, in a form both the live engine and the replay simulator can produce.
 *
 * The rulesets used to read a `ReplayChart` directly, which tied them to the offline replay path. The live engine
 * has the same facts available (a resolved `BeMusicJSON` plus its prepared note arrays) but in a different shape,
 * so the ruleset tables now take this neutral record and each caller supplies an adapter. Everything here is
 * chart-derived and fixed for the whole play — per-play choices (gauge, judge algorithm) travel separately in
 * `ResolveRulesetOptions`.
 */
export interface RulesetChartFacts {
  /** An LRX chart's rank and TOTAL read as a BMS chart's: only bmson differs. */
  sourceFormat: 'bms' | 'bmson' | 'lrx';
  /** Engine lane display mode (`resolveLaneDisplayMode` output) — picks beatoraja's per-mode window tables. */
  laneMode: string;
  /**
   * Raw `#TOTAL` (absolute) / bmson `info.total` (a percentage of the ruleset's default TOTAL). Absent when the chart
   * specified none; each ruleset applies its own default.
   */
  total?: number;
  /** Override for a v0.21 bmson or a mixed-format stitched chart; absent on other charts. */
  totalUnit?: 'absolute' | 'percent';
  /** Chart-level long-note mode after `#LNMODE` / `info.ln_type` resolution. */
  lnMode: LongNoteMode;
  judgeRank: RulesetJudgeRankFacts;
  notes: RulesetNoteCounts;
  /** The beatoraja release a replay was played by, when it is not the current one (`play.beatorajaRules`). */
  beatorajaRules?: BeatorajaRules;
}

export interface RulesetJudgeRankFacts {
  /** Initial judgerank on the internal LR2 percent axis (VERY HARD 25 / HARD 50 / NORMAL 75 / EASY 100). */
  percent: number;
  /** Raw `#RANK` when the chart specified one. */
  sourceRank?: number;
  /** Raw `#DEFEXRANK` (BMS) / `info.judge_rank` (bmson), in the `100 = NORMAL` unit. */
  sourceExRank?: number;
  /** Dynamic `#EXRANKxx` changes (channel `A0`) in chart order, in the same unit as `sourceExRank`. */
  timeline?: ReadonlyArray<{ timeUs: number; exRankValue: number }>;
  /** A stitched NONSTOP chart's later stages taking over the judge rank with their `#RANK`, in time order. */
  stageRanks?: ReadonlyArray<RulesetStageRank>;
}

/**
 * A later NONSTOP stage's `#RANK` setting the judge windows from `timeUs` on: as a chart opening with it does
 * (`'chart'`), or by LR2's NONSTOP rank table (`'lr2-nonstop'`, `resolveLR2NonstopRankWindowsMs`; beatoraja has none and
 * reads the `#RANK` as a chart's own). `'bmson'` is a raw `judge_rank`, `'bms-exrank'` a raw `#DEFEXRANK`, and
 * `'bms-exrank-change'` a stage's `#EXRANKxx`, which only LR2 applies. LR2 and beatoraja judge by them; plugout keeps
 * the first stage's rank, and DX Mode's windows are fixed.
 */
export interface RulesetStageRank {
  timeUs: number;
  rank: number;
  table: 'chart' | 'lr2-nonstop' | 'bmson' | 'bms-exrank' | 'bms-exrank-change';
}

/**
 * Scorable-note tallies by note kind, the long notes by mode: 1 LN, 2 CN, 3 HCN, 4 HLN. The kinds decide how many
 * judgments the notes yield ({@link countJudgmentUnits}) and no ruleset reads them another way. Mines, invisibles, dummies
 * and free-zone notes are excluded — they are never scorable.
 */
export interface RulesetNoteCounts {
  /** Scorable notes with no tail. */
  normal: number;
  /** Long notes by mode. */
  long: Readonly<Record<LongNoteMode, number>>;
}

/** {@link RulesetNoteCounts} while its notes are being counted. */
export interface RulesetNoteTally {
  normal: number;
  long: Record<LongNoteMode, number>;
}

const LONG_NOTE_MODES: readonly LongNoteMode[] = [1, 2, 3, 4];

export function createEmptyRulesetNoteCounts(): RulesetNoteTally {
  return { normal: 0, long: { 1: 0, 2: 0, 3: 0, 4: 0 } };
}

/** Total scorable note OBJECTS — every long note counts once, whatever its mode. */
export function countBaseNotes(notes: RulesetNoteCounts): number {
  return notes.normal + notes.long[1] + notes.long[2] + notes.long[3] + notes.long[4];
}

/**
 * How many judgments the notes yield: one for a tap, an LN or an HLN, two (head and tail) for a CN or HCN. It follows from
 * the notes alone, so it is the same under every ruleset; twice it is the theoretical EX-SCORE. Not the number of note
 * objects ({@link countBaseNotes}).
 */
export function countJudgmentUnits(notes: RulesetNoteCounts): number {
  let count = notes.normal;
  for (const mode of LONG_NOTE_MODES) count += notes.long[mode] * longNoteJudgmentUnits(mode);
  return count;
}

/** `notes` with each long note counted under the mode `modeOf` gives its own. */
export function mapLongNoteCounts(
  notes: RulesetNoteCounts,
  modeOf: (mode: LongNoteMode) => LongNoteMode,
): RulesetNoteTally {
  const mapped = createEmptyRulesetNoteCounts();
  mapped.normal = notes.normal;
  for (const mode of LONG_NOTE_MODES) mapped.long[modeOf(mode)] += notes.long[mode];
  return mapped;
}

/** `chart` without the notes `removed` counts (none below zero): the notes a play leaves out of judging. */
export function withoutRulesetNotes(
  chart: RulesetChartFacts,
  removed: RulesetNoteCounts | undefined,
): RulesetChartFacts {
  if (removed === undefined) return chart;
  const notes = createEmptyRulesetNoteCounts();
  notes.normal = Math.max(0, chart.notes.normal - removed.normal);
  for (const mode of LONG_NOTE_MODES) notes.long[mode] = Math.max(0, chart.notes.long[mode] - removed.long[mode]);
  return { ...chart, notes };
}

/** Counts `notes` (scorable play notes) as the ruleset facts do: a note with a tail is a long note of its mode. */
export function countRulesetNotesOf(
  notes: Iterable<{ seconds: number; endSeconds?: number; longNoteMode?: LongNoteMode }>,
  chartLNMode: LongNoteMode,
): RulesetNoteTally {
  const counts = createEmptyRulesetNoteCounts();
  for (const note of notes) {
    const hasTail =
      typeof note.endSeconds === 'number' && Number.isFinite(note.endSeconds) && note.endSeconds > note.seconds;
    if (hasTail) counts.long[note.longNoteMode ?? chartLNMode] += 1;
    else counts.normal += 1;
  }
  return counts;
}
