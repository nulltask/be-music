import { resolveChart, resolveChartLongNoteMode, type ResolvedChart } from '@be-music/chart-model';
import type { BeMusicJSON, PreparedChart } from '@be-music/chart-source';
import { isConditionalAlternative } from '../core/conditional-branches.ts';
import { readChartJudgeRank } from '../core/judge-window.ts';
import type { TimedPlayableNote } from '../playable-notes.ts';
import {
  createEmptyRulesetNoteCounts,
  tallyRulesetNote,
  type RulesetChartFacts,
  type RulesetJudgeRankFacts,
  type RulesetNoteTally,
} from './facts.ts';
import { toMicroseconds } from '../microseconds.ts';

/**
 * Chart-side inputs the engine already has when it builds a play: the resolved JSON plus the prepared note arrays.
 * Structurally a subset of `PreparedPlaybackChartData`, so the engine hands its bundle over verbatim.
 */
export interface EngineRulesetChartInput {
  /** Scorable notes only — free-zone, mine, and invisible notes are excluded upstream. */
  scorableNotes: ReadonlyArray<TimedPlayableNote>;
  /** `resolveLaneDisplayMode` output — picks beatoraja's per-mode window tables. */
  laneDisplayMode: string;
  /** The resolved chart the notes came from (`PreparedPlaybackChartData.resolvedChart`); resolved from `json` if absent. */
  resolvedChart?: Pick<ResolvedChart, 'lnMode' | 'total'>;
}

/** What a chart's notes are counted from. Every part is required, so a count has to say what it leaves out. */
export interface ChartNoteCountInput {
  /** The judged notes only, as {@link EngineRulesetChartInput.scorableNotes}. */
  readonly scorableNotes: readonly TimedPlayableNote[];
  /** The chart's `#CONDITIONAL` blocks, `undefined` for a chart without any. */
  readonly conditionalBlocks: PreparedChart['conditionalBlocks'];
  /** The mode of the long notes that name none of their own. */
  readonly lnMode: ResolvedChart['lnMode'];
}

/**
 * Counts the notes of a chart by kind: its judged notes, with every `#CONDITIONAL` block on its `#DEFAULT` branch. The
 * note count, the gauge and a PRACTICE range's TOTAL all rest on this count.
 */
export function countChartNotes({ scorableNotes, conditionalBlocks, lnMode }: ChartNoteCountInput): RulesetNoteTally {
  const counts = createEmptyRulesetNoteCounts();
  for (const note of scorableNotes)
    if (!isConditionalAlternative(note.event, conditionalBlocks)) tallyRulesetNote(counts, note, lnMode);
  return counts;
}

/** The TOTAL the chart names, as `RulesetChartFacts` / `ReplayChart` record it. */
export function readChartTotal({ total }: Pick<ResolvedChart, 'total'>): RulesetChartFacts['total'] {
  return total.value === undefined ? undefined : { value: total.value, unit: total.unit };
}

/** `#EXRANKxx` changes as `RulesetChartFacts` and `ReplayChart` record them, in microseconds. */
export function toRulesetRankTimeline(
  changes: ReadonlyArray<{ seconds: number; exRankValue: number }>,
): Array<{ timeUs: number; exRankValue: number }> {
  return changes.map(({ seconds, exRankValue }) => ({ timeUs: toMicroseconds(seconds), exRankValue }));
}

/** Chart-level long-note mode after `#LNMODE` / bmson `info.ln_type` resolution (`@be-music/chart-model`). */
export { resolveChartLongNoteMode };

/**
 * Derives the ruleset's chart facts from the engine's own representation. The replay side has a matching adapter
 * (`rulesetChartFactsFromReplay`); both must agree, otherwise a live play and its replay would resolve different
 * rulesets from the same chart.
 */
export function rulesetChartFactsFromChart(
  json: BeMusicJSON,
  chart: EngineRulesetChartInput,
  dynamicJudgeRankChanges: ReadonlyArray<{ seconds: number; exRankValue: number }> = [],
  stageRanks: ReadonlyArray<{
    seconds: number;
    rank: number;
    table: 'chart' | 'lr2-nonstop' | 'bmson' | 'bms-exrank' | 'bms-exrank-change';
  }> = [],
): RulesetChartFacts {
  const resolved = chart.resolvedChart ?? resolveChart(json);
  const chartLNMode = resolved.lnMode;
  const notes = countChartNotes({
    scorableNotes: chart.scorableNotes,
    conditionalBlocks: json.prepared?.conditionalBlocks,
    lnMode: chartLNMode,
  });

  const judgeRank: RulesetJudgeRankFacts = readChartJudgeRank(json);
  if (dynamicJudgeRankChanges.length > 0) {
    judgeRank.timeline = toRulesetRankTimeline(dynamicJudgeRankChanges);
  }
  if (stageRanks.length > 0) {
    judgeRank.stageRanks = stageRanks.map((change) => ({
      timeUs: toMicroseconds(change.seconds),
      rank: change.rank,
      table: change.table,
    }));
  }

  const facts: RulesetChartFacts = {
    sourceFormat: json.sourceFormat,
    laneMode: chart.laneDisplayMode,
    lnMode: chartLNMode,
    judgeRank,
    notes,
  };
  const total = readChartTotal(resolved);
  if (total !== undefined) facts.total = total;
  return facts;
}
