import { resolveResultJudgments } from '@be-music/player-engine/ruleset';
import { BEATORAJA_NUM } from '../runtime-ids.ts';
import { resolveBeatorajaDecideGraphValue, type BeatorajaDecideInput } from './decide.ts';
import type { BeatorajaDensity, BeatorajaDensityReadout, BeatorajaGaugeInput, BeatorajaScoreInput } from './inputs.ts';
import { resolveBeatorajaPlayGraphValue } from './play-graphs.ts';
import type { BeatorajaPlayNumberInput } from './play-numbers.ts';
import { beatorajaPlayScore } from './rates.ts';
import {
  beatorajaAverageDurationMs,
  beatorajaTimingStats,
  resolveBeatorajaResultGaugeState,
  resolveBeatorajaResultGraphValue,
  type BeatorajaResultInput,
} from './result.ts';
import { beatorajaRecordScore, beatorajaSelectScore } from './select-record.ts';
import { resolveBeatorajaSelectGraphValue } from './select-numbers.ts';
import type { BeatorajaSelectInput } from './select.ts';

// The float ids (`FloatPropertyFactory.FloatType`) that no number shares: the others are the numbers' own.
const FLOAT_SCORE_RATE = 1102;
const FLOAT_TOTAL_RATE = 1115;
const FLOAT_GAUGE = 1107;
const FLOAT_AVERAGE_DENSITY = 367;
/** 85 PERFECT … 89 POOR: the judgments' share of the notes, where the same numbers are whole percents. */
const FLOAT_PERFECT_RATE = 85;
const FLOAT_POOR_RATE = 89;

/** What the float values read on every screen. */
interface FloatSources {
  /** The screen's bar graph values, which hold the score, best and target rates. */
  readonly rate: (type: number) => number | undefined;
  /** Whether there is a score to rate, without which its own rates hide. */
  readonly scored: boolean;
  readonly score?: BeatorajaScoreInput;
  readonly hiSpeed?: number;
  readonly gauge?: Pick<BeatorajaGaugeInput, 'current'>;
  readonly density?: BeatorajaDensity;
  readonly total?: number;
  /** How far the play has loaded, 0..1; done when absent. */
  readonly loading?: number;
}

/** A density as the number its two readouts make. */
function densityOf(readout: BeatorajaDensityReadout | undefined): number | undefined {
  return readout !== undefined ? readout.whole + readout.afterDot / 100 : undefined;
}

function floatValue(id: number, sources: FloatSources): number | undefined {
  const { rate, scored, score, density } = sources;
  if (id >= FLOAT_PERFECT_RATE && id <= FLOAT_POOR_RATE) {
    if (score === undefined || score.total <= 0) return undefined;
    return [score.perfect, score.great, score.good, score.bad, score.poor][id - FLOAT_PERFECT_RATE]! / score.total;
  }
  switch (id) {
    case FLOAT_SCORE_RATE:
      return scored ? rate(111) : undefined;
    case FLOAT_TOTAL_RATE:
    case BEATORAJA_NUM.SCORE_RATE2:
      return scored ? rate(110) : undefined;
    case BEATORAJA_NUM.BEST_RATE:
      return rate(113) ?? 0;
    case BEATORAJA_NUM.TARGET_SCORE_RATE:
    case BEATORAJA_NUM.TARGET_TOTAL_RATE:
    case BEATORAJA_NUM.TARGET_SCORE_RATE2:
      return rate(115) ?? 0;
    case BEATORAJA_NUM.HISPEED:
      return sources.hiSpeed;
    case FLOAT_GAUGE:
      return sources.gauge?.current;
    case BEATORAJA_NUM.DENSITY_PEAK:
      return densityOf(density?.peak);
    case BEATORAJA_NUM.DENSITY_END:
      return densityOf(density?.end);
    case FLOAT_AVERAGE_DENSITY:
      return densityOf(density?.average);
    case BEATORAJA_NUM.BMS_TOTAL:
      return sources.total;
    case BEATORAJA_NUM.LOADING_PROGRESS:
      return sources.loading ?? 1;
    default:
      return undefined;
  }
}

/**
 * A play skin's float (`floatvalue[].ref`, Lua's `float_number`; `FloatPropertyFactory.FloatType`), whose ids are not
 * the numbers': `undefined`, which hides it, for one the play has no value for or a graph's or slider's rate. The
 * score's rate so far (1102) and over every note (155 / 1115) and the judgments' shares (85-89), which hide before the
 * first judgment ({@link beatorajaPlayScore}), the record's (183) and the target's rate (122, 135, 157; 0 without one),
 * the hi-speed (310), the gauge in its own units (1107), the chart's
 * densities (360, 362, 367) and TOTAL (368), and the loading progress (165).
 */
export function resolveBeatorajaPlayFloat(id: number, input: BeatorajaPlayNumberInput): number | undefined {
  const { gauge, chart, chartTotal } = input;
  const score = beatorajaPlayScore(input.score);
  return floatValue(id, {
    rate: (type) => resolveBeatorajaPlayGraphValue(type, input),
    scored: score !== undefined,
    hiSpeed: input.hiSpeed,
    ...(score !== undefined ? { score } : {}),
    ...(gauge !== undefined ? { gauge } : {}),
    ...(chart.density !== undefined ? { density: chart.density } : {}),
    ...(chartTotal !== undefined ? { total: chartTotal } : {}),
  });
}

/** The decide screen's float ({@link resolveBeatorajaPlayFloat}), before there is a score or a gauge. */
export function resolveBeatorajaDecideFloat(id: number, input: BeatorajaDecideInput): number | undefined {
  const { facts, playConfig } = input;
  return floatValue(id, {
    rate: () => 0,
    scored: false,
    loading: resolveBeatorajaDecideGraphValue(102, input) ?? 1,
    ...(playConfig?.hiSpeed !== undefined ? { hiSpeed: playConfig.hiSpeed } : {}),
    ...(facts !== undefined ? { density: facts.density } : {}),
    ...(facts?.total !== undefined ? { total: facts.total } : {}),
  });
}

/**
 * The select screen's float ({@link resolveBeatorajaPlayFloat}) for the focused bar, its best record and the rival's.
 * 85-89 hide for a record that keeps no judgments.
 */
export function resolveBeatorajaSelectFloat(id: number, input: BeatorajaSelectInput): number | undefined {
  const chart = input.focused?.kind === 'chart' ? input.chart : undefined;
  const hiSpeed = input.playConfig?.hiSpeed;
  const score = beatorajaRecordScore(input);
  return floatValue(id, {
    rate: (type) => resolveBeatorajaSelectGraphValue(type, input),
    scored: beatorajaSelectScore(input) !== undefined,
    ...(score !== undefined ? { score } : {}),
    ...(hiSpeed !== undefined ? { hiSpeed } : {}),
    ...(chart !== undefined ? { density: chart.density } : {}),
    ...(chart?.total !== undefined ? { total: chart.total } : {}),
  });
}

/**
 * A result skin's float ({@link resolveBeatorajaPlayFloat}), and the ones only a result has: the average duration (372;
 * 0 for a chart without notes and on a course run's result) and the timings' mean (374) and standard deviation (376),
 * in ms.
 */
export function resolveBeatorajaResultFloat(id: number, input: BeatorajaResultInput): number | undefined {
  const { result, facts, playConfig } = input;
  const timings = result.judgeTimings ?? [];
  switch (id) {
    case BEATORAJA_NUM.AVERAGE_DURATION:
      return result.courseRun !== undefined ? 0 : (beatorajaAverageDurationMs(timings, result.score.total) ?? 0);
    case BEATORAJA_NUM.AVERAGE_TIMING:
      return beatorajaTimingStats(timings).mean;
    case BEATORAJA_NUM.STDDEV_TIMING:
      return beatorajaTimingStats(timings).stddev;
  }
  const gauge = resolveBeatorajaResultGaugeState(input);
  const total = facts?.total ?? input.chartTotal;
  return floatValue(id, {
    rate: (type) => resolveBeatorajaResultGraphValue(type, input),
    scored: true,
    score: resolveResultJudgments(result),
    ...(playConfig?.hiSpeed !== undefined ? { hiSpeed: playConfig.hiSpeed } : {}),
    ...(gauge !== undefined ? { gauge: { current: gauge.value } } : {}),
    ...(facts?.density !== undefined ? { density: facts.density } : {}),
    ...(total !== undefined ? { total } : {}),
  });
}
