import type { RandomDraw } from '@be-music/chart-model';
import type {
  ReplayGaugeNotes,
  ReplayGaugeResult,
  ReplayJudgeRank,
  ReplayJudgmentCounts,
  ReplayRecorderInfo,
  ReplayRulesetResult,
} from './format.ts';
import { isRulesetId, RULESET_IDS } from '../ruleset/definitions.ts';
import type { RulesetNoteCounts } from '../ruleset/facts.ts';
import { resolveGaugeShiftLadder } from '../ruleset/gauge-shift.ts';

/** Structural problem in a serialized replay (or course replay), with the field path in the message. */
export class ReplayParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReplayParseError';
  }
}

/**
 * The name of every field of `Shape`. A field added to the type does not compile until it is listed here, and a name the
 * type does not have does not compile either.
 */
export type FieldNames<Shape> = { readonly [Field in keyof Shape]-?: true };

/** The fields of a `Shape` as a file has them: none is checked yet, and only the names of the type can be read. */
export type RawFields<Shape> = { readonly [Field in keyof Shape]?: unknown };

/**
 * `record` as the fields of `Shape`, refused when it holds any other: the build that wrote one may have judged by it, so
 * reading on without it could change a result silently (ADR 0075). `path` is empty for the root of a file.
 */
export function onlyKnownFields<Shape>(
  record: Record<string, unknown>,
  path: string,
  names: { readonly [Field in keyof Shape]-?: unknown },
): RawFields<Shape> {
  for (const key of Object.keys(record)) {
    // A value a host left `undefined` is not written to a file.
    if (!Object.hasOwn(names, key) && record[key] !== undefined)
      throw new ReplayParseError(`${path === '' ? '' : `${path}.`}${key}: unknown field`);
  }
  return record as RawFields<Shape>;
}

/** An object that holds the fields of `Shape` and no others ({@link onlyKnownFields}). */
export function expectFields<Shape>(
  value: unknown,
  path: string,
  names: { readonly [Field in keyof Shape]-?: unknown },
): RawFields<Shape> {
  return onlyKnownFields<Shape>(expectRecord(value, path), path, names);
}

const RECORDER_FIELDS: FieldNames<ReplayRecorderInfo> = {
  name: true,
  version: true,
  build: true,
  engine: true,
  platform: true,
};

export function parseRecorder(raw: unknown): ReplayRecorderInfo {
  const recorder = expectFields<ReplayRecorderInfo>(raw, 'recorder', RECORDER_FIELDS);
  const parsed: ReplayRecorderInfo = {};
  for (const key of Object.keys(RECORDER_FIELDS) as Array<keyof ReplayRecorderInfo>) {
    const value = optionalString(recorder[key], `recorder.${key}`);
    if (value !== undefined) parsed[key] = value;
  }
  return parsed;
}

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

export function parseResults(
  results: Record<string, unknown>,
  prefix = 'results',
): Record<string, ReplayRulesetResult> {
  const parsed: Record<string, ReplayRulesetResult> = {};
  for (const [key, raw] of Object.entries(results)) {
    // Assigning it would set the map's prototype instead of adding the result.
    if (key === '__proto__') throw new ReplayParseError(`${prefix}: "__proto__" names no ruleset`);
    const record = expectFields<ReplayRulesetResult>(raw, `${prefix}.${key}`, RESULT_FIELDS);
    const judge = expectFields<ReplayJudgmentCounts>(record.judge, `${prefix}.${key}.judge`, JUDGMENT_COUNT_FIELDS);
    const gauge = expectFields<ReplayGaugeResult>(record.gauge, `${prefix}.${key}.gauge`, GAUGE_RESULT_FIELDS);
    const result: ReplayRulesetResult = {
      ruleset: expectString(record.ruleset, `${prefix}.${key}.ruleset`),
      judge: {
        pgreat: expectFiniteNumber(judge.pgreat, `${prefix}.${key}.judge.pgreat`),
        great: expectFiniteNumber(judge.great, `${prefix}.${key}.judge.great`),
        good: expectFiniteNumber(judge.good, `${prefix}.${key}.judge.good`),
        bad: expectFiniteNumber(judge.bad, `${prefix}.${key}.judge.bad`),
        poor: expectFiniteNumber(judge.poor, `${prefix}.${key}.judge.poor`),
        emptyPoor: expectFiniteNumber(judge.emptyPoor, `${prefix}.${key}.judge.emptyPoor`),
      },
      fast: expectFiniteNumber(record.fast, `${prefix}.${key}.fast`),
      slow: expectFiniteNumber(record.slow, `${prefix}.${key}.slow`),
      exScore: expectFiniteNumber(record.exScore, `${prefix}.${key}.exScore`),
      noteCount: expectFiniteNumber(record.noteCount, `${prefix}.${key}.noteCount`),
      maxCombo: expectFiniteNumber(record.maxCombo, `${prefix}.${key}.maxCombo`),
      gauge: {
        type: expectString(gauge.type, `${prefix}.${key}.gauge.type`),
        final: expectFiniteNumber(gauge.final, `${prefix}.${key}.gauge.final`),
        cleared: gauge.cleared === true,
      },
    };
    if (record.minePoor !== undefined)
      result.minePoor = expectNonNegativeInteger(record.minePoor, `${prefix}.${key}.minePoor`);
    if (record.judgedNotes !== undefined)
      result.judgedNotes = expectNonNegativeInteger(record.judgedNotes, `${prefix}.${key}.judgedNotes`);
    if (record.fullCombo !== undefined) {
      if (typeof record.fullCombo !== 'boolean')
        throw new ReplayParseError(`${prefix}.${key}.fullCombo: expected a boolean`);
      result.fullCombo = record.fullCombo;
    }
    if (record.playedNoteCount !== undefined) {
      result.playedNoteCount = expectNonNegativeInteger(record.playedNoteCount, `${prefix}.${key}.playedNoteCount`);
    }

    if (gauge.values !== undefined)
      result.gauge.values = parseGaugeValues(gauge.values, `${prefix}.${key}.gauge.values`);
    if (gauge.failedMidPlay !== undefined) result.gauge.failedMidPlay = gauge.failedMidPlay === true;
    if (gauge.source !== undefined) {
      if (!isRulesetId(gauge.source))
        throw new ReplayParseError(`${prefix}.${key}.gauge.source: expected lr2, beatoraja or dx`);
      result.gauge.source = gauge.source;
    }
    const score = optionalFiniteNumber(record.score, `${prefix}.${key}.score`);
    if (score !== undefined) result.score = score;
    const djLevel = optionalString(record.djLevel, `${prefix}.${key}.djLevel`);
    if (djLevel !== undefined) result.djLevel = djLevel;
    if (record.course !== undefined) {
      const course = expectFields<ReplayCourseCombo>(record.course, `${prefix}.${key}.course`, COURSE_COMBO_FIELDS);
      result.course = {
        combo: expectFiniteNumber(course.combo, `${prefix}.${key}.course.combo`),
        maxCombo: expectFiniteNumber(course.maxCombo, `${prefix}.${key}.course.maxCombo`),
      };
    }
    parsed[key] = result;
  }
  return parsed;
}

export function expectNonNegativeInteger(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new ReplayParseError(`${path}: expected a non-negative integer`);
  }
  return value;
}

export function expectRecord(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ReplayParseError(`${path}: expected an object`);
  }
  return value as Record<string, unknown>;
}

export function expectString(value: unknown, path: string): string {
  if (typeof value !== 'string') {
    throw new ReplayParseError(`${path}: expected a string`);
  }
  return value;
}

export function optionalString(value: unknown, path: string): string | undefined {
  if (value === undefined) return undefined;
  return expectString(value, path);
}

export function expectFiniteNumber(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ReplayParseError(`${path}: expected a finite number`);
  }
  return value;
}

export function optionalFiniteNumber(value: unknown, path: string): number | undefined {
  if (value === undefined) return undefined;
  return expectFiniteNumber(value, path);
}

const RANDOM_DRAW_COMMANDS: ReadonlySet<string> = new Set(['RANDOM', 'SETRANDOM', 'SWITCH', 'SETSWITCH']);
const RANDOM_DRAW_FIELDS: FieldNames<RandomDraw> = { command: true, range: true, value: true };

/** Parses a list of `#RANDOM` / `#SWITCH` draws (`play.randomDraws`, a NONSTOP stage's `randomDraws`) at `at`. */
export function parseRandomDraws(value: unknown, at: string): RandomDraw[] {
  if (!Array.isArray(value)) {
    throw new ReplayParseError(`${at}: expected an array`);
  }
  return value.map((entry: unknown, index): RandomDraw => {
    const path = `${at}[${index}]`;
    const { command, range, value: drawn } = expectFields<RandomDraw>(entry, path, RANDOM_DRAW_FIELDS);
    if (typeof command !== 'string' || !RANDOM_DRAW_COMMANDS.has(command)) {
      throw new ReplayParseError(`${path}.command: expected 'RANDOM' | 'SETRANDOM' | 'SWITCH' | 'SETSWITCH'`);
    }
    if (typeof range !== 'number' || !Number.isInteger(range) || range < 1) {
      throw new ReplayParseError(`${path}.range: expected a positive integer`);
    }
    const fixed = command === 'SETRANDOM' || command === 'SETSWITCH';
    if (typeof drawn !== 'number' || !Number.isInteger(drawn) || drawn < 1 || (fixed ? range !== 1 : drawn > range)) {
      throw new ReplayParseError(`${path}.value: expected an integer in 1..range (range 1 for a #SET… line)`);
    }
    return { command: command as RandomDraw['command'], range, value: drawn };
  });
}

/** Every ruleset's auto-shift ladders: a single play's, and each course kind's. */
const COURSE_GAUGE_LADDERS = RULESET_IDS.flatMap((ruleset) =>
  (['grade', 'expert'] as const).map((kind) => resolveGaugeShiftLadder(ruleset, kind)),
);
const SHIFT_GAUGE_IDS = new Set([
  ...RULESET_IDS.flatMap((ruleset) => resolveGaugeShiftLadder(ruleset)),
  ...COURSE_GAUGE_LADDERS.flat(),
  // Picked on LR2, the corrected HAZARD stands in HAZARD's place on the ladder.
  'DEATH-CORRECTED',
]);

/**
 * Auto-shift gauge snapshots, keyed by gauge id of any ruleset's ladder (`resolveGaugeShiftLadder`); a course carry
 * holds one course ladder complete, dead gauges included.
 */
export function parseGaugeValues(raw: unknown, path: string, courseOnly = false): Record<string, number> {
  const record = expectRecord(raw, path);
  const keys: ReadonlySet<string> = courseOnly ? new Set(COURSE_GAUGE_LADDERS.flat()) : SHIFT_GAUGE_IDS;
  const values: Record<string, number> = {};
  for (const [key, rawValue] of Object.entries(record)) {
    if (!keys.has(key)) throw new ReplayParseError(`${path}.${key}: unknown source gauge`);
    const value = expectFiniteNumber(rawValue, `${path}.${key}`);
    if (value < 0 || value > (courseOnly ? 100 : 120))
      throw new ReplayParseError(`${path}.${key}: gauge outside source range`);
    values[key] = value;
  }
  if (
    courseOnly &&
    !COURSE_GAUGE_LADDERS.some(
      (ladder) => ladder.length === Object.keys(values).length && ladder.every((key) => values[key] !== undefined),
    )
  )
    throw new ReplayParseError(`${path}: expected every gauge of one course ladder`);
  return values;
}

const NOTE_COUNT_FIELDS: FieldNames<RulesetNoteCounts> = { normal: true, long: true };
const LONG_NOTE_COUNT_FIELDS: FieldNames<RulesetNoteCounts['long']> = { 1: true, 2: true, 3: true, 4: true };

/** A play's or an unreached stage's note counts by kind. */
export function parseRulesetNoteCounts(raw: unknown, path: string): RulesetNoteCounts {
  const notes = expectFields<RulesetNoteCounts>(raw, path, NOTE_COUNT_FIELDS);
  const long = expectFields<RulesetNoteCounts['long']>(notes.long, `${path}.long`, LONG_NOTE_COUNT_FIELDS);
  return {
    normal: expectFiniteNumber(notes.normal, `${path}.normal`),
    long: {
      1: expectFiniteNumber(long[1], `${path}.long.1`),
      2: expectFiniteNumber(long[2], `${path}.long.2`),
      3: expectFiniteNumber(long[3], `${path}.long.3`),
      // Older course replays count their HLNs among the LNs.
      4: long[4] === undefined ? 0 : expectFiniteNumber(long[4], `${path}.long.4`),
    },
  };
}

const GAUGE_NOTE_FIELDS: FieldNames<ReplayGaugeNotes> = { all: true, autoScratch: true, uncounted: true };

export function parseGaugeNotes(raw: unknown, path: string): ReplayGaugeNotes {
  const notes = expectFields<ReplayGaugeNotes>(raw, path, GAUGE_NOTE_FIELDS);
  const parsed: ReplayGaugeNotes = { all: parseRulesetNoteCounts(notes.all, `${path}.all`) };
  for (const key of ['autoScratch', 'uncounted'] as const) {
    if (notes[key] !== undefined) parsed[key] = parseRulesetNoteCounts(notes[key], `${path}.${key}`);
  }
  return parsed;
}

type ReplayRankChange = NonNullable<ReplayJudgeRank['timeline']>[number];
type ReplayStageRank = NonNullable<ReplayJudgeRank['stageRanks']>[number];

const JUDGE_RANK_FIELDS: FieldNames<ReplayJudgeRank> = {
  percent: true,
  sourceRank: true,
  sourceExRank: true,
  timeline: true,
  stageRanks: true,
};
const RANK_CHANGE_FIELDS: FieldNames<ReplayRankChange> = { timeUs: true, exRankValue: true };
const STAGE_RANK_FIELDS: FieldNames<ReplayStageRank> = { timeUs: true, rank: true, table: true };

/** The judge rank of a replay's chart, or of an unreached stage's facts. */
export function parseJudgeRank(raw: unknown, path: string): ReplayJudgeRank {
  const judgeRank = expectFields<ReplayJudgeRank>(raw, path, JUDGE_RANK_FIELDS);
  const parsed: ReplayJudgeRank = { percent: expectFiniteNumber(judgeRank.percent, `${path}.percent`) };
  const sourceRank = optionalFiniteNumber(judgeRank.sourceRank, `${path}.sourceRank`);
  if (sourceRank !== undefined) parsed.sourceRank = sourceRank;
  const sourceExRank = optionalFiniteNumber(judgeRank.sourceExRank, `${path}.sourceExRank`);
  if (sourceExRank !== undefined) parsed.sourceExRank = sourceExRank;
  if (judgeRank.timeline !== undefined) parsed.timeline = parseRankTimeline(judgeRank.timeline, `${path}.timeline`);
  if (judgeRank.stageRanks !== undefined)
    parsed.stageRanks = parseStageRanks(judgeRank.stageRanks, `${path}.stageRanks`);
  return parsed;
}

function parseRankTimeline(value: unknown, listPath: string): ReplayRankChange[] {
  if (!Array.isArray(value)) throw new ReplayParseError(`${listPath}: expected an array`);
  return value.map((entry, index) => {
    const path = `${listPath}[${index}]`;
    const change = expectFields<ReplayRankChange>(entry, path, RANK_CHANGE_FIELDS);
    return {
      timeUs: expectFiniteNumber(change.timeUs, `${path}.timeUs`),
      exRankValue: expectFiniteNumber(change.exRankValue, `${path}.exRankValue`),
    };
  });
}

function parseStageRanks(value: unknown, listPath: string): ReplayStageRank[] {
  if (!Array.isArray(value)) throw new ReplayParseError(`${listPath}: expected an array`);
  return value.map((entry, index) => {
    const path = `${listPath}[${index}]`;
    const { timeUs, rank, table } = expectFields<ReplayStageRank>(entry, path, STAGE_RANK_FIELDS);
    if (
      table !== 'chart' &&
      table !== 'lr2-nonstop' &&
      table !== 'bmson' &&
      table !== 'bms-exrank' &&
      table !== 'bms-exrank-change'
    ) {
      throw new ReplayParseError(
        `${path}.table: expected 'chart', 'lr2-nonstop', 'bmson', 'bms-exrank' or 'bms-exrank-change'`,
      );
    }
    return {
      timeUs: expectFiniteNumber(timeUs, `${path}.timeUs`),
      rank: expectFiniteNumber(rank, `${path}.rank`),
      table,
    };
  });
}
