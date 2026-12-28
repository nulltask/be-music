import type { RandomDraw } from '@be-music/chart-model';
import type { ReplayGaugeNotes, ReplayRecorderInfo, ReplayRulesetResult } from './format.ts';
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

const RECORDER_KEYS = ['name', 'version', 'build', 'engine', 'platform'] as const;

export function parseRecorder(recorder: Record<string, unknown>): ReplayRecorderInfo {
  const parsed: ReplayRecorderInfo = {};
  for (const key of RECORDER_KEYS) {
    const value = optionalString(recorder[key], `recorder.${key}`);
    if (value !== undefined) parsed[key] = value;
  }
  return parsed;
}

export function parseResults(
  results: Record<string, unknown>,
  prefix = 'results',
): Record<string, ReplayRulesetResult> {
  const parsed: Record<string, ReplayRulesetResult> = {};
  for (const [key, raw] of Object.entries(results)) {
    // Assigning it would set the map's prototype instead of adding the result.
    if (key === '__proto__') throw new ReplayParseError(`${prefix}: "__proto__" names no ruleset`);
    const record = expectRecord(raw, `${prefix}.${key}`);
    const judge = expectRecord(record.judge, `${prefix}.${key}.judge`);
    const gauge = expectRecord(record.gauge, `${prefix}.${key}.gauge`);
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
      const course = expectRecord(record.course, `${prefix}.${key}.course`);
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

/** Parses a list of `#RANDOM` / `#SWITCH` draws (`play.randomDraws`, a NONSTOP stage's `randomDraws`) at `at`. */
export function parseRandomDraws(value: unknown, at: string): RandomDraw[] {
  if (!Array.isArray(value)) {
    throw new ReplayParseError(`${at}: expected an array`);
  }
  return value.map((entry: unknown, index): RandomDraw => {
    const path = `${at}[${index}]`;
    const draw = expectRecord(entry, path);
    const { command, range, value: drawn } = draw;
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

/** A play's or an unreached stage's note counts by kind. */
export function parseRulesetNoteCounts(raw: unknown, path: string): RulesetNoteCounts {
  const notes = expectRecord(raw, path);
  const long = expectRecord(notes.long, `${path}.long`);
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

export function parseGaugeNotes(raw: unknown, path: string): ReplayGaugeNotes {
  const notes = expectRecord(raw, path);
  const parsed: ReplayGaugeNotes = { all: parseRulesetNoteCounts(notes.all, `${path}.all`) };
  for (const key of ['autoScratch', 'uncounted'] as const) {
    if (notes[key] !== undefined) parsed[key] = parseRulesetNoteCounts(notes[key], `${path}.${key}`);
  }
  return parsed;
}
