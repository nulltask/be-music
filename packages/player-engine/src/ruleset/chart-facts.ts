import { resolveChart, resolveChartLongNoteMode, type ResolvedChart } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { isConditionalAlternative } from '../core/conditional-branches.ts';
import { readChartJudgeRank } from '../core/judge-window.ts';
import type { TimedPlayableNote } from '../playable-notes.ts';
import { createEmptyRulesetNoteCounts, type RulesetChartFacts, type RulesetJudgeRankFacts } from './facts.ts';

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

/** The TOTAL the chart names, as `RulesetChartFacts` / `ReplayChart` record it. */
export function readChartTotal({ total }: Pick<ResolvedChart, 'total'>): RulesetChartFacts['total'] {
  return total.value === undefined ? undefined : { value: total.value, unit: total.unit };
}

/** `#EXRANKxx` changes as `RulesetChartFacts` and `ReplayChart` record them, in microseconds. */
export function toRulesetRankTimeline(
  changes: ReadonlyArray<{ seconds: number; exRankValue: number }>,
): Array<{ timeUs: number; exRankValue: number }> {
  return changes.map(({ seconds, exRankValue }) => ({ timeUs: Math.round(seconds * 1_000_000), exRankValue }));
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
  const notes = createEmptyRulesetNoteCounts();
  for (const note of chart.scorableNotes) {
    // A `#CONDITIONAL` block's alternatives are not counted: the chart is counted with its `#DEFAULT` branches.
    if (isConditionalAlternative(note.event, json.prepared?.conditionalBlocks)) continue;
    const hasTail =
      typeof note.endSeconds === 'number' && Number.isFinite(note.endSeconds) && note.endSeconds > note.seconds;
    if (hasTail) {
      notes.long[note.longNoteMode ?? chartLNMode] += 1;
    } else {
      notes.normal += 1;
    }
  }

  const judgeRank: RulesetJudgeRankFacts = readChartJudgeRank(json);
  if (dynamicJudgeRankChanges.length > 0) {
    judgeRank.timeline = toRulesetRankTimeline(dynamicJudgeRankChanges);
  }
  if (stageRanks.length > 0) {
    judgeRank.stageRanks = stageRanks.map((change) => ({
      timeUs: Math.round(change.seconds * 1_000_000),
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
