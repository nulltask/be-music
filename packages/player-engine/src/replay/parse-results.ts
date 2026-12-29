import { isRulesetId } from '../ruleset/definitions.ts';
import type { ReplayGaugeResult, ReplayJudgmentCounts, ReplayResults, ReplayRulesetResult } from './format.ts';
import {
  expectFields,
  expectFiniteNumber,
  expectNonNegativeInteger,
  expectString,
  optionalFiniteNumber,
  optionalString,
  parseBoolean,
  parseGaugeValues,
  ReplayParseError,
  type FieldNames,
} from './parse.ts';

/** Ruleset id used for the engine's own summary cached into `results` at record time. */
export const REPLAY_NATIVE_RULESET_ID = 'be-music/native';

const RESULTS_FIELDS: FieldNames<ReplayResults> = { native: true, secondPlayer: true };
const RESULT_FIELDS: FieldNames<ReplayRulesetResult> = {
  ruleset: true,
  judge: true,
  fast: true,
  slow: true,
  exScore: true,
  noteCount: true,
  fullCombo: true,
  playedNoteCount: true,
  maxCombo: true,
  minePoor: true,
  judgedNotes: true,
  score: true,
  djLevel: true,
  gauge: true,
  course: true,
};
const JUDGMENT_COUNT_FIELDS: FieldNames<ReplayJudgmentCounts> = {
  pgreat: true,
  great: true,
  good: true,
  bad: true,
  poor: true,
  emptyPoor: true,
};
const GAUGE_RESULT_FIELDS: FieldNames<ReplayGaugeResult> = {
  values: true,
  type: true,
  source: true,
  final: true,
  cleared: true,
  failedMidPlay: true,
};
type ReplayCourseCombo = NonNullable<ReplayRulesetResult['course']>;
const COURSE_COMBO_FIELDS: FieldNames<ReplayCourseCombo> = { combo: true, maxCombo: true };

/** The results a replay caches: the engine's own, of each player. */
export function parseResults(raw: unknown): ReplayResults {
  const results = expectFields<ReplayResults>(raw, 'results', RESULTS_FIELDS);
  const parsed: ReplayResults = {};
  for (const player of ['native', 'secondPlayer'] as const) {
    if (results[player] !== undefined) parsed[player] = parseNativeResult(results[player], `results.${player}`);
  }
  return parsed;
}

/** One result the engine itself had. */
export function parseNativeResult(raw: unknown, path: string): ReplayRulesetResult {
  const record = expectFields<ReplayRulesetResult>(raw, path, RESULT_FIELDS);
  if (record.ruleset !== REPLAY_NATIVE_RULESET_ID)
    throw new ReplayParseError(`${path}.ruleset: expected '${REPLAY_NATIVE_RULESET_ID}'`);
  const judge = expectFields<ReplayJudgmentCounts>(record.judge, `${path}.judge`, JUDGMENT_COUNT_FIELDS);
  const gauge = expectFields<ReplayGaugeResult>(record.gauge, `${path}.gauge`, GAUGE_RESULT_FIELDS);
  const result: ReplayRulesetResult = {
    ruleset: REPLAY_NATIVE_RULESET_ID,
    judge: {
      pgreat: expectFiniteNumber(judge.pgreat, `${path}.judge.pgreat`),
      great: expectFiniteNumber(judge.great, `${path}.judge.great`),
      good: expectFiniteNumber(judge.good, `${path}.judge.good`),
      bad: expectFiniteNumber(judge.bad, `${path}.judge.bad`),
      poor: expectFiniteNumber(judge.poor, `${path}.judge.poor`),
      emptyPoor: expectFiniteNumber(judge.emptyPoor, `${path}.judge.emptyPoor`),
    },
    fast: expectFiniteNumber(record.fast, `${path}.fast`),
    slow: expectFiniteNumber(record.slow, `${path}.slow`),
    exScore: expectFiniteNumber(record.exScore, `${path}.exScore`),
    noteCount: expectFiniteNumber(record.noteCount, `${path}.noteCount`),
    maxCombo: expectFiniteNumber(record.maxCombo, `${path}.maxCombo`),
    gauge: {
      type: expectString(gauge.type, `${path}.gauge.type`),
      final: expectFiniteNumber(gauge.final, `${path}.gauge.final`),
      cleared: parseBoolean(gauge.cleared, `${path}.gauge.cleared`),
    },
  };
  if (record.minePoor !== undefined) result.minePoor = expectNonNegativeInteger(record.minePoor, `${path}.minePoor`);
  if (record.judgedNotes !== undefined)
    result.judgedNotes = expectNonNegativeInteger(record.judgedNotes, `${path}.judgedNotes`);
  if (record.fullCombo !== undefined) result.fullCombo = parseBoolean(record.fullCombo, `${path}.fullCombo`);
  if (record.playedNoteCount !== undefined) {
    result.playedNoteCount = expectNonNegativeInteger(record.playedNoteCount, `${path}.playedNoteCount`);
  }

  if (gauge.values !== undefined) result.gauge.values = parseGaugeValues(gauge.values, `${path}.gauge.values`);
  if (gauge.failedMidPlay !== undefined)
    result.gauge.failedMidPlay = parseBoolean(gauge.failedMidPlay, `${path}.gauge.failedMidPlay`);
  if (gauge.source !== undefined) {
    if (!isRulesetId(gauge.source)) throw new ReplayParseError(`${path}.gauge.source: expected lr2, beatoraja or dx`);
    result.gauge.source = gauge.source;
  }
  const score = optionalFiniteNumber(record.score, `${path}.score`);
  if (score !== undefined) result.score = score;
  const djLevel = optionalString(record.djLevel, `${path}.djLevel`);
  if (djLevel !== undefined) result.djLevel = djLevel;
  if (record.course !== undefined) {
    const course = expectFields<ReplayCourseCombo>(record.course, `${path}.course`, COURSE_COMBO_FIELDS);
    result.course = {
      combo: expectFiniteNumber(course.combo, `${path}.course.combo`),
      maxCombo: expectFiniteNumber(course.maxCombo, `${path}.course.maxCombo`),
    };
  }
  return result;
}
