import type { BeMusicRank, BeMusicTotal } from '@be-music/chart-source';
import { PLAY_MODE_LAYOUTS, type RandomDraw } from '@be-music/chart-model';
import type { ReplayGaugeNotes, ReplayJudgeRank, ReplayRecorderInfo } from './format.ts';
import { RULESET_IDS } from '../ruleset/definitions.ts';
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

/** Reads the value a replay file has for a field; `undefined` leaves the field out. */
export type FieldParser<Value> = (raw: unknown, path: string) => Value;

export function parseBoolean(raw: unknown, path: string): boolean {
  if (typeof raw !== 'boolean') throw new ReplayParseError(`${path}: expected a boolean`);
  return raw;
}

/** One of the names of a union, every one of which has to be given: a new one that a replay cannot read does not compile. */
export function oneOf<Name extends string>(names: Readonly<Record<Name, true>>): FieldParser<Name> {
  return (raw, path) => {
    if (typeof raw !== 'string' || !Object.hasOwn(names, raw))
      throw new ReplayParseError(`${path}: expected ${Object.keys(names).join(' | ')}`);
    return raw as Name;
  };
}

/** An integer whose every value has to be given, as {@link oneOf} takes the names of a union. */
export function oneOfIntegers<Value extends number>(values: Readonly<Record<Value, true>>): FieldParser<Value> {
  return (raw, path) => {
    if (typeof raw !== 'number' || !Object.hasOwn(values, String(raw)))
      throw new ReplayParseError(`${path}: expected ${Object.keys(values).join(' | ')}`);
    return raw as Value;
  };
}

/** A playable lane, as the notes and the inputs of a replay name it: `11`..`1Z` and `21`..`2Z`. */
export function expectChannel(raw: unknown, path: string): string {
  if (typeof raw !== 'string' || !/^[12][0-9A-Z]$/.test(raw))
    throw new ReplayParseError(`${path}: expected a normalized playable lane`);
  return raw;
}

const LANE_MODES: ReadonlySet<string> = new Set([
  ...Object.values(PLAY_MODE_LAYOUTS).map(({ label }) => label),
  'FOOTPEDAL',
  // A chart without a note on a lane.
  'UNKNOWN',
]);

/** A lane mode as the engine names it (`resolveLaneDisplayMode`): it picks the judge windows, the gauge and the scratch. */
export function expectLaneMode(raw: unknown, path: string): string {
  if (typeof raw !== 'string' || !LANE_MODES.has(raw)) {
    throw new ReplayParseError(`${path}: unknown lane mode ${JSON.stringify(raw)}`);
  }
  return raw;
}

/** When the recording was made, as `Date.toISOString` writes it. */
export function parseCreatedAt(raw: unknown): string | undefined {
  if (raw === undefined) return undefined;
  const createdAt = expectString(raw, 'createdAt');
  const time = Date.parse(createdAt);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== createdAt)
    throw new ReplayParseError('createdAt: expected an ISO 8601 time in UTC');
  return createdAt;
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

export function expectPositiveNumber(raw: unknown, path: string): number {
  const value = expectFiniteNumber(raw, path);
  if (!(value > 0)) throw new ReplayParseError(`${path}: expected a positive number`);
  return value;
}

/** Reads a number from `first` to `last`, both included. */
export function numberFrom(
  first: number,
  last: number,
  parse: FieldParser<number> = expectFiniteNumber,
): FieldParser<number> {
  return (raw, path) => {
    const value = parse(raw, path);
    if (value < first || value > last) throw new ReplayParseError(`${path}: expected ${first}..${last}`);
    return value;
  };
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
      4: expectFiniteNumber(long[4], `${path}.long.4`),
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
  rank: true,
  defExRank: true,
  timeline: true,
  stageRanks: true,
};
const RANK_CHANGE_FIELDS: FieldNames<ReplayRankChange> = { timeUs: true, exRankValue: true };
const STAGE_RANK_FIELDS: FieldNames<ReplayStageRank> = { timeUs: true, rank: true, table: true };

const RANK_FIELDS: FieldNames<BeMusicRank> = { value: true, unit: true };
const TOTAL_FIELDS: FieldNames<BeMusicTotal> = { value: true, unit: true };

function parseRank(raw: unknown, path: string): BeMusicRank {
  const { value, unit } = expectFields<BeMusicRank>(raw, path, RANK_FIELDS);
  if (unit !== 'index' && unit !== 'percent') throw new ReplayParseError(`${path}.unit: expected index or percent`);
  return { value: expectFiniteNumber(value, `${path}.value`), unit };
}

/** The TOTAL of a replay's chart, or of an unreached stage's facts. */
export function parseTotal(raw: unknown, path: string): BeMusicTotal {
  const { value, unit } = expectFields<BeMusicTotal>(raw, path, TOTAL_FIELDS);
  if (unit !== 'absolute' && unit !== 'percent')
    throw new ReplayParseError(`${path}.unit: expected absolute or percent`);
  return { value: expectFiniteNumber(value, `${path}.value`), unit };
}

/** The judge rank of a replay's chart, or of an unreached stage's facts. */
export function parseJudgeRank(raw: unknown, path: string): ReplayJudgeRank {
  const judgeRank = expectFields<ReplayJudgeRank>(raw, path, JUDGE_RANK_FIELDS);
  const parsed: ReplayJudgeRank = {};
  if (judgeRank.rank !== undefined) parsed.rank = parseRank(judgeRank.rank, `${path}.rank`);
  const defExRank = optionalFiniteNumber(judgeRank.defExRank, `${path}.defExRank`);
  if (defExRank !== undefined) parsed.defExRank = defExRank;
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
