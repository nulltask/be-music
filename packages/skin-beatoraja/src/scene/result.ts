import { recordPlayFromResult, type BestRecord } from '@be-music/player-engine/records';
import { resolveResultJudgments, type ClearLamp } from '@be-music/player-engine/ruleset';
import type {
  ChartRanking,
  CourseView,
  EarlyLateCount,
  GaugeHistorySample,
  JudgmentKind,
  ScoreHistorySample,
} from '@be-music/player-scene-model';
import { clamp } from '@be-music/shared-utils/core';
import {
  BEATORAJA_GAUGE_MODE,
  beatorajaGaugeModeFromString,
  type BeatorajaGaugeMode,
  type BeatorajaGaugeState,
} from '../elements/gauge.ts';
import {
  BEATORAJA_NUM,
  BEATORAJA_OP,
  BEATORAJA_TEXT,
  computeJudgeExistOps,
  computeResultRankOp,
} from '../runtime-ids.ts';
import { resolveBeatorajaChartOps } from './chart-ops.ts';
import { resolveBeatorajaScreenOps, type BeatorajaScreenOpInput } from './screen-ops.ts';
import { resolveBeatorajaScreenText, type BeatorajaScreenTextInput } from './screen-text.ts';
import { resolveBeatorajaChartText, resolveBeatorajaPlayerText, type BeatorajaChartTextInput } from './chart-text.ts';
import { beatorajaClearLampOp } from './clear-lamp.ts';
import {
  resolveBeatorajaComparisonNumber,
  resolveBeatorajaComparisonOps,
  resolveBeatorajaScoreRateValue,
} from './comparison.ts';
import { resolveBeatorajaCourseStageOps, resolveBeatorajaCourseText } from './course.ts';
import type {
  BeatorajaChartFacts,
  BeatorajaComparison,
  BeatorajaEarlyLate,
  BeatorajaGaugeInput,
  BeatorajaNoteBreakdown,
  BeatorajaScoreInput,
} from './inputs.ts';
import { BEATORAJA_CLEAR_INDICES } from './option-index.ts';
import { resolveBeatorajaGaugeState } from './play-graphs.ts';
import { resolveBeatorajaConstantOps, resolveBeatorajaGaugeTypeOps } from './play-ops.ts';
import { beatorajaRankingNumber, beatorajaResultRankingPosition } from './ranking.ts';
import { beatorajaJudgeRate, beatorajaVolumeRate } from './rates.ts';
import {
  beatorajaGenericRankOps,
  beatorajaRankOps,
  resolveBeatorajaScoreNumber,
  type BeatorajaScoreNumberInput,
} from './score.ts';
import {
  beatorajaPlayConfigNumber,
  beatorajaScreenNumber,
  type BeatorajaPlayConfigOptions,
  type BeatorajaScreenNumberInput,
} from './screen-numbers.ts';
import { beatorajaSongNumber } from './song-numbers.ts';

/** What a result skin reads of a run's result: the parts of `PlayResult` it shows (a `PlayResult` is one). */
export interface BeatorajaResultFacts {
  readonly score: BeatorajaScoreInput;
  /** Note POORs alone when the result display folds empty POORs into `score.poor` (LR2). */
  readonly judgedPoor?: number;
  readonly fast?: number;
  readonly slow?: number;
  readonly maxCombo: number;
  /** The final gauge in percent, read when the engine's final gauge is not given. */
  readonly gauge?: number;
  readonly gaugeType?: string;
  /** The gauge's clear border in percent, read with {@link gauge}. */
  readonly gaugeBorder?: number;
  /** The TOTAL the gauge ran on, read with {@link gauge}. */
  readonly gaugeTotal?: number;
  /** The gauge {@link gaugeHistory} is of when it is not the play's own. */
  readonly gaugeGraphType?: string;
  readonly cleared: boolean;
  readonly lamp?: ClearLamp;
  readonly gaugeHistory?: readonly GaugeHistorySample[];
  readonly scoreHistory?: readonly ScoreHistorySample[];
  /** Every timed judgment, oldest first. */
  readonly judgeTimings?: readonly { readonly deltaMs: number; readonly judge: string }[];
  /** The early / late counts, else counted from `judgeTimings`. */
  readonly earlyLate?: BeatorajaEarlyLate;
  /** The course a stage or a course run belongs to. */
  readonly course?: CourseView;
  /** What a course run's result has beside its summed score. */
  readonly courseRun?: {
    /** The run's BP, which counts the notes of the stages it never reached. */
    readonly missCount?: number;
    /** The notes of the stages {@link judgeTimings} are of; every note when absent. */
    readonly playedNotes?: number;
    /** The stages, whose joined history {@link gaugeHistory} holds. */
    readonly stageHistories?: readonly { readonly gaugeHistory: readonly GaugeHistorySample[] }[];
  };
}

/** What a result skin reads. */
export interface BeatorajaResultInput
  extends BeatorajaScreenNumberInput, BeatorajaScreenOpInput, Omit<BeatorajaScreenTextInput, 'result'> {
  readonly result: BeatorajaResultFacts;
  /**
   * The player's best record on the chart (or the course) from before the run; absent when none was stored, which reads
   * as beatoraja's empty `ScoreData` does.
   */
  readonly previousBest?: Partial<Pick<BestRecord, 'lamp' | 'exScore' | 'maxCombo' | 'missCount'>>;
  /** The target the play ran against (a ghost, a rank); absent without one. */
  readonly target?: { readonly exScore: number; readonly name?: string };
  /** The ranking the play was sent to; absent for a play not sent. */
  readonly ranking?: ChartRanking;
  /** What the chart's ops and numbers read of the chart as played. */
  readonly facts?: Partial<BeatorajaChartFacts>;
  /** The chart's `#PLAYLEVEL` and header BPM. */
  readonly playLevel?: number | string;
  readonly bpm?: number;
  /** Whether the play showed its BGA; neither BGA op is lit when absent. */
  readonly bga?: boolean;
  /** The play options the hi-speed, note display time and judge timing numbers show. */
  readonly playConfig?: BeatorajaPlayConfigOptions;
  /** The player's name (text 2). */
  readonly playerName?: string;
  /** The gauge the play ended on as the engine reports it (its border, TOTAL and type); else the result's gauge. */
  readonly gauge?: BeatorajaGaugeInput;
  /** The chart's `#TOTAL` as written. */
  readonly chartTotal?: number;
  /** The chart's note kinds. */
  readonly breakdown?: BeatorajaNoteBreakdown;
  /** The chart played. */
  readonly chart?: BeatorajaChartTextInput;
}

const RESULT_GAUGES = new WeakMap<BeatorajaResultFacts, BeatorajaGaugeInput | undefined>();

/**
 * The final gauge: the engine's, else the result's percentage out of 100 under its gauge type, with its clear border and
 * TOTAL when the result has them.
 */
function resultGauge(input: BeatorajaResultInput): BeatorajaGaugeInput | undefined {
  if (input.gauge !== undefined) return input.gauge;
  const { result } = input;
  if (RESULT_GAUGES.has(result)) return RESULT_GAUGES.get(result);
  const gauge =
    result.gauge !== undefined
      ? {
          current: result.gauge,
          max: 100,
          ...(result.gaugeType !== undefined ? { type: result.gaugeType } : {}),
          ...(result.gaugeBorder !== undefined ? { clearThreshold: result.gaugeBorder } : {}),
          ...(result.gaugeTotal !== undefined ? { effectiveTotal: result.gaugeTotal } : {}),
        }
      : undefined;
  RESULT_GAUGES.set(result, gauge);
  return gauge;
}

const NO_EARLY_LATE: EarlyLateCount = { early: 0, late: 0 };
const TIMING_EARLY_LATE = new WeakMap<readonly { deltaMs: number; judge: string }[], BeatorajaEarlyLate>();

/**
 * The early (< 0 ms) and late (> 0 ms) counts of each judgment among `timings`; a judgment on time counts as neither
 * here, and the early number of its judgment adds it.
 * There is no `MISS` entry: the engine gives an empty POOR no timing, so every one counts as early
 * ({@link BeatorajaEarlyLate}).
 */
export function beatorajaEarlyLateFromTimings(
  timings: readonly { readonly deltaMs: number; readonly judge: string }[],
): BeatorajaEarlyLate {
  const cached = TIMING_EARLY_LATE.get(timings);
  if (cached !== undefined) return cached;
  const counts: Record<JudgmentKind, { early: number; late: number }> = {
    PERFECT: { ...NO_EARLY_LATE },
    GREAT: { ...NO_EARLY_LATE },
    GOOD: { ...NO_EARLY_LATE },
    BAD: { ...NO_EARLY_LATE },
    POOR: { ...NO_EARLY_LATE },
  };
  for (const timing of timings) {
    const count = counts[timing.judge as JudgmentKind];
    if (count === undefined || timing.deltaMs === 0) continue;
    if (timing.deltaMs < 0) count.early += 1;
    else count.late += 1;
  }
  TIMING_EARLY_LATE.set(timings, counts);
  return counts;
}

/** The furthest a timing may be, in ms, to count in the timing distribution (`AbstractResult.distRange`). */
const TIMING_RANGE_MS = 150;

/** What a judgment more than a BAD away counts for in the average duration, in ms (`ScoreData.avgjudge`). */
const MISSED_DURATION_MS = 1000;

/**
 * The mean and the standard deviation (population) of the timings, in ms, over the ones within 150 ms, each cut to a
 * whole millisecond as beatoraja's `TimingDistribution` counts them. The mean is positive when the play was early, as
 * there (a note's time minus the press's). 0 and 0 without any.
 */
export interface BeatorajaTimingStats {
  readonly mean: number;
  readonly stddev: number;
}

const TIMING_STATS = new WeakMap<readonly { deltaMs: number }[], BeatorajaTimingStats>();

/** The mean and standard deviation of the timings' offsets (numbers 374-377), kept per timing list. */
export function beatorajaTimingStats(timings: readonly { readonly deltaMs: number }[]): BeatorajaTimingStats {
  const cached = TIMING_STATS.get(timings);
  if (cached !== undefined) return cached;
  let count = 0;
  let sum = 0;
  let squares = 0;
  for (const { deltaMs } of timings) {
    const early = -Math.trunc(deltaMs);
    if (Math.abs(early) > TIMING_RANGE_MS) continue;
    count += 1;
    sum += early;
    squares += early * early;
  }
  const mean = count > 0 ? sum / count : 0;
  const stats: BeatorajaTimingStats =
    count > 0 ? { mean, stddev: Math.sqrt(Math.max(0, squares / count - mean * mean)) } : { mean: 0, stddev: 0 };
  TIMING_STATS.set(timings, stats);
  return stats;
}

/**
 * The average duration (`ScoreData.avgjudge`, numbers 372 / 373), in ms: how far off every note was judged, a POOR and
 * a note never judged counting 1000 ms. `undefined` for a chart without notes.
 */
export function beatorajaAverageDurationMs(
  timings: readonly { readonly deltaMs: number; readonly judge: string }[],
  notes: number,
): number | undefined {
  if (notes <= 0) return undefined;
  let judged = 0;
  let sum = 0;
  for (const { deltaMs, judge } of timings) {
    if (judge === 'POOR') continue;
    judged += 1;
    sum += Math.abs(deltaMs);
  }
  return (sum + MISSED_DURATION_MS * Math.max(0, notes - judged)) / notes;
}

const NO_TIMINGS: readonly { deltaMs: number; judge: string }[] = [];

/**
 * The average duration a result shows, in ms. A course run's is its stages' durations added up over every note of the
 * course (`CourseResult.updateScoreDatabase`, beatoraja 0.9.0; it was never set before), so a stage the run never
 * reached adds no duration, and it is 0 without notes. `undefined` for a chart without notes.
 */
export function beatorajaResultDurationMs({
  judgeTimings,
  score,
  courseRun,
}: Pick<BeatorajaResultFacts, 'judgeTimings' | 'score' | 'courseRun'>): number | undefined {
  if (courseRun === undefined) return beatorajaAverageDurationMs(judgeTimings ?? NO_TIMINGS, score.total);
  if (judgeTimings === undefined || score.total <= 0) return 0;
  const played = courseRun.playedNotes ?? score.total;
  return ((beatorajaAverageDurationMs(judgeTimings, played) ?? 0) * played) / score.total;
}

/** The two digits after the dot of a value drawn as `(int) value` and these, with the value's sign. */
function afterDot(value: number): number {
  return Math.trunc((Math.abs(value) * 100) % 100) * (value < 0 ? -1 : 1) || 0;
}

/**
 * The run's BP as beatoraja's `ScoreData.getMinbp()` counts it: BAD, POOR and empty POOR, plus the notes a run that
 * ended early never judged (`BMSPlayer.createScoreData`). This is the BP the run's best record keeps. A course adds the
 * notes of the stages it never reached, so a course run reads the BP its result was summed with.
 */
function missCount({ result }: BeatorajaResultInput): number {
  const { score, judgedPoor, maxCombo, cleared } = result;
  return (
    result.courseRun?.missCount ??
    recordPlayFromResult({
      score: { ...score, emptyPoor: score.emptyPoor ?? 0 },
      ...(judgedPoor !== undefined ? { judgedPoor } : {}),
      maxCombo,
      cleared,
    }).missCount
  );
}

/** The score comparison of a result: with the record from before the run and with the target, when there is one. */
function resultComparison({ previousBest, target }: BeatorajaResultInput): BeatorajaComparison {
  return {
    bestEXScore: previousBest?.exScore ?? 0,
    ...(target !== undefined ? { targetEXScore: target.exScore } : {}),
  };
}

const SCORE_NUMBER_INPUTS = new WeakMap<BeatorajaResultInput, BeatorajaScoreNumberInput>();

function scoreNumberInput(input: BeatorajaResultInput): BeatorajaScoreNumberInput {
  let numbers = SCORE_NUMBER_INPUTS.get(input);
  if (numbers === undefined) {
    const { result } = input;
    const gauge = resultGauge(input);
    // Without counts or timings no judgment has a side, nor in a course run with a stage that kept none.
    const earlyLate =
      result.earlyLate ??
      (result.judgeTimings !== undefined && result.courseRun === undefined
        ? beatorajaEarlyLateFromTimings(result.judgeTimings)
        : undefined);
    numbers = {
      score: {
        ...resolveResultJudgments(result),
        ...(result.fast !== undefined ? { fast: result.fast } : {}),
        ...(result.slow !== undefined ? { slow: result.slow } : {}),
      },
      ...(gauge !== undefined ? { gauge } : {}),
      // A result shows the run's max combo as its combo too: the running combo has long been reset.
      combo: result.maxCombo,
      maxCombo: result.maxCombo,
      ...(earlyLate !== undefined ? { earlyLate } : {}),
      ...(input.chartTotal !== undefined ? { chartTotal: input.chartTotal } : {}),
    };
    SCORE_NUMBER_INPUTS.set(input, numbers);
  }
  return numbers;
}

/**
 * A result skin's number (`value[].ref`, `IntegerPropertyFactory`), `undefined` to hide it as beatoraja does one the
 * result has no value for:
 *
 * - the score numbers ({@link resolveBeatorajaScoreNumber}) of the run, its max combo (75, 105, 174; the combo 104
 *   too), its BP (76, 177) and its clear lamp (370). On a result beatoraja reads 71, 75 and 76 from
 *   `AbstractResult.getNewScore()`, where LR2's are the best record's;
 * - against the record from before the run ({@link BeatorajaResultInput.previousBest}, `getOldScore()`): its EX score
 *   and rate (150, 152, 170, 172, 183 / 184), its max combo and the difference (173, 175), its BP and the difference
 *   (176, 178) and its lamp (371). Without a record the EX score and the lamp are 0; the max combo, the BP and their
 *   differences hide, and so they do for a record that keeps none, as an assisted play's;
 * - the ranking's ({@link beatorajaRankingNumber}) of a play that was sent to it;
 * - against the target 108, 121-123 and their twins ({@link resolveBeatorajaComparisonNumber});
 * - the average duration (372 / 373; {@link beatorajaResultDurationMs}) and the mean and standard deviation of the
 *   timings (374-377), a course run's over every stage;
 * - the chart's numbers ({@link beatorajaSongNumber}), the hi-speed, note display time and judge timing as the player
 *   set them (10, 12, 310-313), the clock and the volumes ({@link beatorajaScreenNumber}), and the play time, 0 (161 /
 *   162).
 *
 * The play counts (77-79) are the select screen's alone.
 */
export function resolveBeatorajaResultNumber(id: number, input: BeatorajaResultInput): number | undefined {
  const { result, previousBest } = input;
  switch (id) {
    case BEATORAJA_NUM.AVERAGE_DURATION:
    case BEATORAJA_NUM.AVERAGE_DURATION_AFTERDOT: {
      const average = beatorajaResultDurationMs(result);
      if (average === undefined) return undefined;
      return id === BEATORAJA_NUM.AVERAGE_DURATION ? Math.trunc(average) : afterDot(average);
    }
    case BEATORAJA_NUM.AVERAGE_TIMING:
    case BEATORAJA_NUM.AVERAGE_TIMING_AFTERDOT: {
      const { mean } = beatorajaTimingStats(result.judgeTimings ?? NO_TIMINGS);
      return id === BEATORAJA_NUM.AVERAGE_TIMING ? Math.trunc(mean) || 0 : afterDot(mean);
    }
    case BEATORAJA_NUM.STDDEV_TIMING:
    case BEATORAJA_NUM.STDDEV_TIMING_AFTERDOT: {
      const { stddev } = beatorajaTimingStats(result.judgeTimings ?? NO_TIMINGS);
      return id === BEATORAJA_NUM.STDDEV_TIMING ? Math.trunc(stddev) : afterDot(stddev);
    }
    case BEATORAJA_NUM.BEST_MISSCOUNT:
    case BEATORAJA_NUM.MISSCOUNT2:
      return missCount(input);
    case BEATORAJA_NUM.TARGET_MAXCOMBO:
      return (previousBest?.maxCombo ?? 0) > 0 ? previousBest!.maxCombo : undefined;
    case BEATORAJA_NUM.DIFF_MAXCOMBO:
      return (previousBest?.maxCombo ?? 0) > 0 ? result.maxCombo - previousBest!.maxCombo! : undefined;
    case BEATORAJA_NUM.TARGET_MISSCOUNT:
      return previousBest?.missCount;
    case BEATORAJA_NUM.DIFF_MISSCOUNT:
      return previousBest?.missCount !== undefined ? missCount(input) - previousBest.missCount : undefined;
    case BEATORAJA_NUM.CLEAR:
      return BEATORAJA_CLEAR_INDICES[result.lamp ?? 'NO_PLAY'];
    case BEATORAJA_NUM.TARGET_CLEAR:
      return BEATORAJA_CLEAR_INDICES[previousBest?.lamp ?? 'NO_PLAY'];
    case BEATORAJA_NUM.PLAYTIME_MINUTE:
    case BEATORAJA_NUM.PLAYTIME_SECOND:
      return 0;
    default: {
      const { score } = scoreNumberInput(input);
      return (
        resolveBeatorajaScoreNumber(id, scoreNumberInput(input)) ??
        resolveBeatorajaComparisonNumber(id, score, score!.total, resultComparison(input)) ??
        beatorajaSongNumber(id, {
          ...(input.facts !== undefined ? { facts: input.facts } : {}),
          ...(input.playLevel !== undefined ? { playLevel: input.playLevel } : {}),
          ...(input.bpm !== undefined ? { bpm: input.bpm } : {}),
        }) ??
        beatorajaPlayConfigNumber(id, input.playConfig ?? {}) ??
        beatorajaScreenNumber(id, input) ??
        beatorajaRankingNumber(id, input.ranking, 'result')
      );
    }
  }
}

/**
 * The ops that compare the run with the record from before it and with the target: a better or the same EX score (330 /
 * 1330), max combo (331 / 1331) and BP (332 / 1332), a better or the same EX score than the target (336 / 1336), the
 * record's rank, the score rate against the record's (335 / 1335, which compare the rates, not the rank letters) and
 * the win, loss or draw ({@link resolveBeatorajaComparisonOps}).
 *
 * beatoraja compares a first play with an empty `ScoreData`: an EX score and a max combo of 0 and a `minbp` of
 * `Integer.MAX_VALUE`. So a first play updates every one it scored on, always updates the BP, equals an EX score or a max
 * combo of 0, and has a record of rank F; the same goes for whatever a record that keeps a lamp alone leaves out.
 */
function resultComparisonOps(input: BeatorajaResultInput): number[] {
  const { result, previousBest, target } = input;
  const score = scoreNumberInput(input).score!;
  const ops: number[] = [];
  const compare = (ahead: number, better: number, same: number): void => {
    if (ahead > 0) ops.push(better);
    else if (ahead === 0) ops.push(same);
  };
  compare(score.exScore - (previousBest?.exScore ?? 0), BEATORAJA_OP.UPDATE_SCORE, BEATORAJA_OP.DRAW_SCORE);
  compare(result.maxCombo - (previousBest?.maxCombo ?? 0), BEATORAJA_OP.UPDATE_MAXCOMBO, BEATORAJA_OP.DRAW_MAXCOMBO);
  compare(
    (previousBest?.missCount ?? Number.POSITIVE_INFINITY) - missCount(input),
    BEATORAJA_OP.UPDATE_MISSCOUNT,
    BEATORAJA_OP.DRAW_MISSCOUNT,
  );
  if (target !== undefined) {
    compare(score.exScore - target.exScore, BEATORAJA_OP.UPDATE_TARGET, BEATORAJA_OP.DRAW_TARGET);
    // The target's own rank, on the 2P side's ops.
    const rank = computeResultRankOp(target.exScore, score.total * 2) - BEATORAJA_OP.RESULT_RANK_AAA_1P;
    ops.push(BEATORAJA_OP.RESULT_RANK_AAA_2P + rank);
  }
  ops.push(...resolveBeatorajaComparisonOps(score, score.total, resultComparison(input)));
  return ops;
}

/**
 * The ops a result skin lights for a run: its gauge's (42 / 43, 1046), the rank ops (200-207, 300-307, 340-347;
 * {@link beatorajaRankOps}) and every generic one the EX score reaches ({@link beatorajaGenericRankOps}),
 * `RESULT_CLEAR` or `RESULT_FAIL`, the clear lamp's op (`beatorajaClearLampOp`; NO PLAY without a lamp), the
 * judgment-exists ops, the comparisons with the record and the target ({@link resultComparisonOps}), the chart's ops
 * ({@link resolveBeatorajaChartOps}, with the chart's facts), CONSTANT's, the BGA's, and for a course its stage ops
 * ({@link resolveBeatorajaCourseStageOps}). `AUTOPLAY_ON` / `AUTOPLAY_OFF` are the play screen's alone, as beatoraja's
 * properties ask for a `BMSPlayer`.
 */
export function resolveBeatorajaResultOps(input: BeatorajaResultInput): number[] {
  const { result, facts } = input;
  const score = scoreNumberInput(input).score!;
  const ops = [
    ...resolveBeatorajaScreenOps(input),
    ...resolveBeatorajaConstantOps(input.playConfig?.visualConstant),
    ...resolveBeatorajaGaugeTypeOps(resultGauge(input)?.type ?? result.gaugeType),
    ...beatorajaRankOps(score, score.total),
    ...beatorajaGenericRankOps(score),
    result.cleared ? BEATORAJA_OP.RESULT_CLEAR : BEATORAJA_OP.RESULT_FAIL,
    beatorajaClearLampOp(result.lamp ?? 'NO_PLAY'),
    ...computeJudgeExistOps(score),
    ...resultComparisonOps(input),
  ];
  if (facts?.traits !== undefined) {
    // Field by field: a spread would read the facts that walk the whole chart.
    const { playVariant, traits, difficulty, judgeRank } = facts;
    ops.push(
      ...resolveBeatorajaChartOps({
        traits,
        ...(playVariant !== undefined ? { playVariant } : {}),
        ...(difficulty !== undefined ? { difficulty } : {}),
        ...(judgeRank !== undefined ? { judgeRank } : {}),
      }),
    );
  }
  if (input.bga !== undefined) ops.push(input.bga ? BEATORAJA_OP.BGA_ON : BEATORAJA_OP.BGA_OFF);
  if (result.course !== undefined) ops.push(...resolveBeatorajaCourseStageOps(result.course));
  return ops;
}

function scoredUnder({ result }: BeatorajaResultInput): BeatorajaScreenTextInput['result'] {
  const { exScore, total } = result.score;
  return { exScore, notes: total, ...(result.gaugeType !== undefined ? { gaugeType: result.gaugeType } : {}) };
}

/**
 * A result skin's text: a course's stage titles (150-159) and, on a course run's result (no stage), the course title as
 * the title and the full title, as beatoraja's `StringPropertyFactory` does for `CourseResult`; the player's name (2)
 * and the target's (1, 3), empty without one; else the chart's song texts and every screen's
 * ({@link resolveBeatorajaScreenText}), with what the run was scored under (1014).
 */
export function resolveBeatorajaResultText(id: number, input: BeatorajaResultInput): string | undefined {
  const course = input.result.course;
  if (course !== undefined) {
    const courseText = resolveBeatorajaCourseText(id, course);
    if (courseText !== undefined) return courseText;
    if (course.stageIndex === undefined && (id === BEATORAJA_TEXT.TITLE || id === BEATORAJA_TEXT.FULLTITLE)) {
      return course.title;
    }
  }
  return (
    resolveBeatorajaPlayerText(id, { playerName: input.playerName, targetName: input.target?.name }) ??
    resolveBeatorajaChartText(id, input.chart) ??
    resolveBeatorajaScreenText(id, { ...input, result: scoredUnder(input) })
  );
}

/** The final gauge as a gauge element draws it ({@link resolveBeatorajaGaugeState}). */
export function resolveBeatorajaResultGaugeState(input: BeatorajaResultInput): BeatorajaGaugeState | undefined {
  return resolveBeatorajaGaugeState(resultGauge(input));
}

/** The final gauge in percent of its maximum; 0 without a gauge. */
export function resolveBeatorajaResultGaugePercent(input: BeatorajaResultInput): number {
  const gauge = resultGauge(input);
  return gauge !== undefined && gauge.max > 0 ? (gauge.current / gauge.max) * 100 : 0;
}

/**
 * A result skin's bar graph or slider as a rate (`FloatPropertyFactory.RateType`): the EX score's (110 / 111, 147), the
 * record's (112 / 113) and the target's (114 / 115), the judgments' share (140-145), the volumes (17-19) and the place
 * in the ranking's list (8).
 * `undefined` for another type.
 */
export function resolveBeatorajaResultGraphValue(type: number, input: BeatorajaResultInput): number | undefined {
  if (type === 8) return beatorajaResultRankingPosition(input.ranking);
  const { score } = scoreNumberInput(input);
  return (
    resolveBeatorajaScoreRateValue(type, score, score!.total, resultComparison(input)) ??
    beatorajaJudgeRate(type, score, input.result.maxCombo) ??
    beatorajaVolumeRate(type, input.volumes)
  );
}

/** The gauge graph of a result (`gaugegraph[]`), its values as fractions of the gauge's maximum. */
export interface BeatorajaGaugeGraph {
  /** The gauge whose colours the graph takes (`SkinGaugeGraphObject.typetable`). */
  readonly mode: BeatorajaGaugeMode;
  /** The clear border: the graph is drawn in other colours from it up. */
  readonly border: number;
  /** The gauge over the play: from `progress` (0..1) on it holds `value` (0..1), until the next one. */
  readonly points: readonly { readonly progress: number; readonly value: number }[];
  /** Where a course's stages meet (0..1). */
  readonly sections: readonly number[];
}

const GAUGE_GRAPHS = new WeakMap<BeatorajaResultFacts, BeatorajaGaugeGraph>();

/**
 * The gauge graph of a result, the same object for one result: the gauge shown (`gaugeGraphType` once the player
 * stepped the graph to another gauge), its border and its history, and where a course's stages meet. `undefined`
 * without a history.
 */
export function resolveBeatorajaResultGaugeGraph(input: BeatorajaResultInput): BeatorajaGaugeGraph | undefined {
  const { result } = input;
  const { gaugeHistory = [] } = result;
  if (gaugeHistory.length === 0) return undefined;
  let graph = GAUGE_GRAPHS.get(result);
  if (graph === undefined) {
    const mode = beatorajaGaugeModeFromString(result.gaugeGraphType ?? result.gaugeType);
    const ownBorder = result.gaugeGraphType === undefined ? result.gaugeBorder : undefined;
    graph = {
      mode,
      border: clamp((ownBorder ?? defaultGaugeBorder(mode)) / 100, 0, 1),
      points: gaugeHistory.map(({ progress, value }) => ({ progress, value: clamp(value / 100, 0, 1) })),
      sections: courseSections(result),
    };
    GAUGE_GRAPHS.set(result, graph);
  }
  return graph;
}

/** The clear border of a gauge whose play did not report one, in percent (`GaugeProperty.SEVENKEYS`). */
function defaultGaugeBorder(mode: BeatorajaGaugeMode): number {
  if (mode === BEATORAJA_GAUGE_MODE.ASSISTEASY) return 60;
  return mode <= BEATORAJA_GAUGE_MODE.NORMAL ? 80 : 0;
}

/** Where the stages of a joined course graph (`joinCourseStageHistories`) meet; none for one play's own graph. */
function courseSections({ gaugeHistory = [], courseRun, course }: BeatorajaResultFacts): number[] {
  const stages = courseRun?.stageHistories;
  if (stages === undefined) return [];
  // A stage the run never reached holds the two samples of an empty gauge.
  const counts = (course?.stages ?? stages).map((_stage, index) => stages[index]?.gaugeHistory.length ?? 2);
  if (counts.reduce((sum, count) => sum + count, 0) !== gaugeHistory.length) return [];
  const sections: number[] = [];
  let index = 0;
  for (const count of counts.slice(0, -1)) {
    index += count;
    const start = gaugeHistory[index]?.progress;
    if (start !== undefined) sections.push(start);
  }
  return sections;
}
