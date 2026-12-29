import {
  computeChartFingerprint,
  computeFingerprintOfDocument,
  createPlayFingerprintDocument,
} from '@be-music/chart-model';
import { isPreparedChart } from '@be-music/chart-source';
import {
  normalizeCourseConstraints,
  prepareNonstopCourse,
  resolveNonstopRun,
  type PrepareNonstopCourseResult,
} from '@be-music/player-engine/course';
import {
  resolveChartRulesetFacts,
  resolveCourseStageChartFingerprints,
  verifyReplayChart,
  type BeMusicCourseReplay,
  type RulesetChartFacts,
  type StagedCourseReplay,
  type NonstopCourseReplay,
  type ReplayNonstopStagePlacement,
} from '@be-music/player-engine/replay';
import type { PlayVerification } from '../scores/played-chart.ts';

type ChartJSON = Parameters<typeof computeChartFingerprint>[0];

/** A course stage's chart as the client loaded it (`#RANDOM` / `#SWITCH` still in), sent for the server to rebuild. */
export interface StageChartInput {
  /** The course stage, zero-based. */
  stage: number;
  /** The parsed chart (`BeMusicJSON`). Never stored. */
  chart: unknown;
  /** Whether the chart is a `.pms` file. This and `pedal` are the lane-mode inputs that are not in the chart itself. */
  pms?: boolean;
  /** Whether the chart's file or folder name marks channel 17 as a foot pedal (`hasFootPedalPath`). Never the name. */
  pedal?: boolean;
}

/** Why the stage charts of a course run do not back up its log. */
export type StageChartRejection =
  /** A stage the server must rebuild came without its chart. */
  | 'stage-chart-required'
  /** A stage chart is not a chart the engine can read. */
  | 'stage-chart-invalid'
  /** A stage chart does not hash to the chart fingerprint the log names for the stage. */
  | 'stage-chart-fingerprint-mismatch'
  /** An unreached stage's facts are not the stage chart's (its note count would be wrong). */
  | 'course-stage-facts-mismatch'
  /** The stage charts, stitched again, are not the chart the NONSTOP play was recorded on. */
  | 'nonstop-chart-mismatch'
  /** The chart the NONSTOP play carries is not the stitched chart (`verifyReplayChart`). */
  | 'replay-chart-mismatch'
  /** The NONSTOP run's stage map (placements, note stages, stages reached) is not what the stitched chart gives. */
  | 'nonstop-stage-mismatch';

export type StageChartCheck =
  /** `verification`: of a NONSTOP run, the layer its stitched play passed (docs/scoreboard.md section 5.3). */
  { ok: true; verification?: PlayVerification } | { ok: false; reason: StageChartRejection; stage?: number };

interface LoadedChart {
  json: ChartJSON;
  /** The lane-mode input the fingerprints and facts read, standing in for the chart's path: `.pms`, `FP` or none. */
  chartPath: '.pms' | 'FP' | undefined;
}

type Loaded = { ok: true; charts: Map<number, LoadedChart> } | Extract<StageChartCheck, { ok: false }>;

function isChartJSON(value: unknown): value is ChartJSON {
  if (typeof value !== 'object' || value === null) return false;
  const chart = value as Record<string, unknown>;
  return (
    (chart.sourceFormat === 'bms' || chart.sourceFormat === 'bmson' || chart.sourceFormat === 'lrx') &&
    typeof chart.metadata === 'object' &&
    chart.metadata !== null &&
    typeof chart.resources === 'object' &&
    chart.resources !== null &&
    Array.isArray(chart.events) &&
    // The server prepares the chart itself: what a client worked out for one is not in its file.
    !isPreparedChart(chart)
  );
}

/**
 * The charts of `stages`, each checked against the chart fingerprint the course log names for it: a stage's chart is
 * the same chart the client loaded only when it hashes to that fingerprint.
 */
function loadStageCharts(
  courseLog: BeMusicCourseReplay,
  inputs: readonly StageChartInput[],
  stages: readonly number[],
): Loaded {
  const byStage = new Map(inputs.map((input) => [input.stage, input]));
  const fingerprints = resolveCourseStageChartFingerprints(courseLog);
  const charts = new Map<number, LoadedChart>();
  for (const stage of stages) {
    const input = byStage.get(stage);
    if (input === undefined) return { ok: false, reason: 'stage-chart-required', stage };
    if (!isChartJSON(input.chart)) return { ok: false, reason: 'stage-chart-invalid', stage };
    const chartPath = input.pms === true ? '.pms' : input.pedal === true ? 'FP' : undefined;
    let fingerprint: string;
    try {
      fingerprint = computeChartFingerprint(input.chart, { chartPath });
    } catch {
      return { ok: false, reason: 'stage-chart-invalid', stage };
    }
    if (fingerprint !== fingerprints[stage]) return { ok: false, reason: 'stage-chart-fingerprint-mismatch', stage };
    charts.set(stage, { json: input.chart, chartPath });
  }
  return { ok: true, charts };
}

/** The facts a ruleset counts an unreached stage's notes from. The rest (judge rank, TOTAL) never reaches the result. */
function noteCountFacts(facts: RulesetChartFacts) {
  return {
    sourceFormat: facts.sourceFormat,
    laneMode: facts.laneMode,
    lnMode: facts.lnMode,
    notes: { normal: facts.notes.normal, long: { ...facts.notes.long } },
  };
}

/**
 * The unreached stages of a course run (one played stage by stage) come with their charts: each must hash to the chart
 * fingerprint the log names for the stage, and the stage's facts — what its notes count as BP — must be the ones the
 * client's own helper (`resolveChartRulesetFacts`) derives from that chart. Without this a failed run could lower its BP
 * by understating the notes it never reached.
 */
export function checkUnreachedStageCharts(
  courseLog: StagedCourseReplay,
  inputs: readonly StageChartInput[],
): StageChartCheck {
  const unreached = courseLog.stages.flatMap((entry, index) => (entry.played ? [] : [index]));
  const loaded = loadStageCharts(courseLog, inputs, unreached);
  if (!loaded.ok) return loaded;
  for (const index of unreached) {
    const entry = courseLog.stages[index]!;
    if (entry.played) continue;
    const { json, chartPath } = loaded.charts.get(index)!;
    let facts: RulesetChartFacts;
    try {
      facts = resolveChartRulesetFacts(json, { laneModeExtension: chartPath });
    } catch {
      return { ok: false, reason: 'stage-chart-invalid', stage: index };
    }
    if (JSON.stringify(noteCountFacts(facts)) !== JSON.stringify(noteCountFacts(entry.facts))) {
      return { ok: false, reason: 'course-stage-facts-mismatch', stage: index };
    }
  }
  return { ok: true };
}

const sameStage = (left: ReplayNonstopStagePlacement, right: ReplayNonstopStagePlacement): boolean =>
  left.offsetUs === right.offsetUs &&
  left.windowStartUs === right.windowStartUs &&
  left.windowEndUs === right.windowEndUs &&
  left.rate === right.rate;

/**
 * Rebuilds a NONSTOP run's stitched chart from its stage charts with the pipeline the host stitched it with
 * (`prepareNonstopCourse` in `@be-music/player-engine/course`, which is deterministic): each stage chart (checked against its
 * chart fingerprint) resolved with the `#RANDOM` draws its stage recorded, the course's long-note constraint applied,
 * and the stages stitched with the recorded connections and placement. The stitched play (`nonstop.replay`) must have been
 * recorded on that chart: its play fingerprint must be the rebuilt chart's, and so must the chart it carries, which the
 * run is judged from (`verifyReplayChart`). The run's stage map must be the one the rebuilt chart gives
 * (`resolveNonstopRun`): the stage placements, and which stage each note belongs to.
 */
export function checkNonstopStageCharts(
  courseLog: NonstopCourseReplay,
  inputs: readonly StageChartInput[],
  playFingerprint: string,
): StageChartCheck {
  const run = courseLog.nonstop;
  const loaded = loadStageCharts(
    courseLog,
    inputs,
    run.stages.map((_stage, index) => index),
  );
  if (!loaded.ok) return loaded;
  let prepared: PrepareNonstopCourseResult;
  try {
    prepared = prepareNonstopCourse(
      run.stages.map((stage, index) => {
        const { json, chartPath } = loaded.charts.get(index)!;
        return { chart: json, chartPath, randomDraws: stage.randomDraws ?? [] };
      }),
      {
        constraints: normalizeCourseConstraints(courseLog.course.constraints),
        connections: run.connections,
        placement: run.placement,
      },
    );
  } catch {
    return { ok: false, reason: 'nonstop-chart-mismatch' };
  }
  if (!prepared.ok) return { ok: false, reason: 'nonstop-chart-mismatch', ...stageOf(prepared.stage) };
  const { course } = prepared;
  // The stitched chart is played as `nonstop.bms`: no lane-mode extension, unless its stages are `.pms` charts.
  const pms = course.stages.some((stage) => stage.chartPath === '.pms');
  const document = (pms ? [undefined, '.pms'] : [undefined])
    .map((chartPath) => createPlayFingerprintDocument(course.chart, { chartPath }))
    .find((candidate) => computeFingerprintOfDocument(candidate) === playFingerprint);
  if (document === undefined) return { ok: false, reason: 'nonstop-chart-mismatch' };
  const played = verifyReplayChart(run.replay, document, {
    chart: course.chart,
    stageRanks: course.map.stageRanks,
  });
  if (played.status === 'mismatch') return { ok: false, reason: 'replay-chart-mismatch' };

  const rebuilt = resolveNonstopRun(course, run.replay);
  const misplaced = rebuilt.stages.findIndex((stage, index) => !sameStage(stage, run.stages[index]!));
  if (misplaced >= 0) return { ok: false, reason: 'nonstop-stage-mismatch', stage: misplaced };
  if (rebuilt.noteStages.some((stage, index) => stage !== run.noteStages[index])) {
    return { ok: false, reason: 'nonstop-stage-mismatch' };
  }
  return { ok: true, verification: played.status === 'verified' ? 'L5' : 'L4' };
}

function stageOf(stage: number | undefined): { stage?: number } {
  return stage === undefined ? {} : { stage };
}
