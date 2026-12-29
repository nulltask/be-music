import type { PlayerChartPlayOptions } from '@be-music/chart-model';
import type { CourseLaneOption } from '../course/stage-rules.ts';
import type { BmsonTotalMode } from '../ruleset/bmson-total.ts';
import type { CourseGaugeSet, CourseJudgeConstraint, RulesetCourseKind } from '../ruleset/course.ts';
import {
  clampCustomJudgeRate,
  DEFAULT_BEATORAJA_CUSTOM_JUDGE,
  type BeatorajaCustomJudge,
} from '../ruleset/custom-judge.ts';
import {
  GAUGE_TYPES,
  isGaugePick,
  type GaugeAutoShift,
  type GaugePick,
  type GaugeShiftBottom,
} from '../ruleset/gauge-type.ts';
import type { ReplayControlInputEvent, ReplayCourseCarry, ReplayCourseStage, ReplayPlay } from './format.ts';
import type { ReplayEnd } from './end.ts';
import { parseReplayAnalogScratch, parseReplayInputSources } from './input-sources.ts';
import {
  isTwoPlayerReplay,
  parseBattle,
  parseExtraNotes,
  parseLongNoteModifier,
  parseLongNoteOverride,
  parseLR2Extra,
  parseLR2Mania,
  parseMineModifier,
  parseScrollModifier,
  parseSevenToNine,
  parseSideSwitches,
  recordedGaugeAutoShift,
  recordedRandomLane,
} from './modifiers.ts';
import { parseReplayOptionChanges, parseReplayOptionState } from './options.ts';
import {
  expectFields,
  expectFiniteNumber,
  expectNonNegativeInteger,
  expectPositiveNumber,
  expectRecord,
  oneOf,
  oneOfIntegers,
  onlyKnownFields,
  parseBoolean,
  parseGaugeNotes,
  parseGaugeValues,
  parseRandomDraws,
  ReplayParseError,
  type FieldNames,
  type FieldParser,
  type RawFields,
} from './parse.ts';
import { parseReplayRules } from './rules.ts';
import { parseReplayTempoChanges, parseReplayViewChanges, parseReplayViewState } from './view.ts';

type OptionalPlayField = {
  [Field in keyof ReplayPlay]-?: Record<never, never> extends Pick<ReplayPlay, Field> ? Field : never;
}[keyof ReplayPlay];

// Before the readers of `play`, which take it as a value.
const COURSE_STAGE_FIELDS: FieldNames<ReplayCourseStage> = {
  kind: true,
  gaugeSet: true,
  judge: true,
  carryIn: true,
  rate: true,
  gaugeNotes: true,
};

/** A switch that a play records only while it was on, or always: `false` and absent say the same. */
const parseSwitch: FieldParser<true | undefined> = (raw, path) => (parseBoolean(raw, path) ? true : undefined);

function parseGaugePick(raw: unknown, path: string): GaugePick {
  if (!isGaugePick(raw)) {
    throw new ReplayParseError(
      `${path}: expected one of ${GAUGE_TYPES.join(' | ')}, optionally qualified with its source (lr2:HARD)`,
    );
  }
  return raw;
}

const unlessEmpty =
  <Entry>(parse: FieldParser<Entry[]>): FieldParser<Entry[] | undefined> =>
  (raw, path) => {
    const entries = parse(raw, path);
    return entries.length > 0 ? entries : undefined;
  };

/**
 * How each optional field of a replay's `play` is read, in the order the replay gets them. A field added to
 * {@link ReplayPlay} does not compile until it has an entry, so no replay loses a setting when it is read back.
 */
const OPTIONAL_PLAY_FIELDS: { readonly [Field in OptionalPlayField]: FieldParser<ReplayPlay[Field]> } = {
  analogScratch: parseReplayAnalogScratch,
  randomLane: parseRandomLane,
  dpFlip: parseSwitch,
  judgeWindowOverrideMs: expectFiniteNumber,
  randomDraws: parseRandomDraws,
  endOnFailure: parseSwitch,
  bmsonTotalMode: oneOf<BmsonTotalMode>({ beatoraja: true, spec: true }),
  bottomShiftableGauge: oneOf<GaugeShiftBottom>({ 'ASSIST-EASY': true, EASY: true, GROOVE: true }),
  gaugeAutoShift: (raw, path) => recordedGaugeAutoShift(parseGaugeAutoShift(raw, path)),
  course: (raw, path) => parseCourseStage(expectFields<ReplayCourseStage>(raw, path, COURSE_STAGE_FIELDS)),
  openingMeasureUs: expectPositiveNumber,
  tempo: (raw, path) => {
    const tempo = expectPositiveNumber(raw, path);
    return tempo === 1 ? undefined : tempo;
  },
  tempoChanges: unlessEmpty(parseReplayTempoChanges),
  view: parseReplayViewState,
  viewChanges: unlessEmpty(parseReplayViewChanges),
  controlInputs: unlessEmpty(parseControlInputs),
  lr2Gambol: oneOfIntegers<1 | 2>({ 1: true, 2: true }),
  judgeAlgorithm: oneOf<NonNullable<ReplayPlay['judgeAlgorithm']>>({ combo: true, duration: true, lowest: true }),
  customJudge: parseCustomJudge,
  playerChartPlayOptions: parsePlayerChartPlayOptions,
  longNotes: parseLongNoteModifier,
  longNoteOverride: parseLongNoteOverride,
  mines: parseMineModifier,
  scroll: parseScrollModifier,
  battle: parseBattle,
  sevenToNine: parseSevenToNine,
  extraNotes: parseExtraNotes,
  lr2Extra: parseLR2Extra,
  lr2Mania: parseLR2Mania,
  anyKey: parseSwitch,
  options: parseReplayOptionState,
  optionChanges: unlessEmpty(parseReplayOptionChanges),
};

/** Every field of a replay's `play`: the optional ones by their readers, and those every play has. */
const PLAY_FIELDS: { readonly [Field in keyof ReplayPlay]-?: unknown } = {
  ...OPTIONAL_PLAY_FIELDS,
  inputSources: true,
  mode: true,
  autoScratch: true,
  gauge: true,
  end: true,
  rules: true,
};

/** The `play` section of a replay file. */
export function parseReplayPlay(record: Record<string, unknown>): ReplayPlay {
  const play = record as RawFields<ReplayPlay>;
  // The rules before anything else: a play of other rules is refused by their version, not by a field that came with
  // them.
  const rules = parseReplayRules(play.rules);
  onlyKnownFields<ReplayPlay>(record, 'play', PLAY_FIELDS);
  const { mode } = play;
  if (mode !== 'manual' && mode !== 'auto') throw new ReplayParseError(`play.mode: expected 'manual' | 'auto'`);
  if (play.inputSources === undefined) {
    throw new ReplayParseError('play.inputSources: required');
  }
  const parsed: ReplayPlay = {
    inputSources: parseReplayInputSources(play.inputSources),
    mode,
    rules,
    autoScratch: parseSideSwitches(play.autoScratch, 'play.autoScratch'),
    gauge: parseGauge(play.gauge, 'play.gauge'),
    end: parseReplayEnd(play.end),
  };
  for (const field of Object.keys(OPTIONAL_PLAY_FIELDS) as OptionalPlayField[]) {
    if (play[field] === undefined) continue;
    const value = OPTIONAL_PLAY_FIELDS[field](play[field], `play.${field}`);
    if (value !== undefined) Object.assign(parsed, { [field]: value });
  }
  if (parsed.gauge.p2 !== undefined && !isTwoPlayerReplay(parsed))
    throw new ReplayParseError('play.gauge.p2: only a two-player play has one');
  return parsed;
}

const GAUGE_FIELDS: FieldNames<ReplayPlay['gauge']> = { p1: true, p2: true };

function parseGauge(raw: unknown, path: string): ReplayPlay['gauge'] {
  const { p1, p2 } = expectFields<ReplayPlay['gauge']>(raw, path, GAUGE_FIELDS);
  return {
    p1: parseGaugePick(p1, `${path}.p1`),
    ...(p2 !== undefined ? { p2: parseGaugePick(p2, `${path}.p2`) } : {}),
  };
}

type ReplayRandomLane = NonNullable<ReplayPlay['randomLane']>;
const parseGaugeAutoShift = oneOf<GaugeAutoShift>({
  NONE: true,
  CONTINUE: true,
  SURVIVAL_TO_GROOVE: true,
  BEST_CLEAR: true,
  SELECT_TO_UNDER: true,
});

const RANDOM_LANE_FIELDS: FieldNames<ReplayRandomLane> = { p1: true, p2: true };

function parseRandomLane(raw: unknown, path: string): ReplayRandomLane | undefined {
  const randomLane = expectFields<ReplayRandomLane>(raw, path, RANDOM_LANE_FIELDS);
  const parsed: ReplayRandomLane = {};
  for (const side of ['p1', 'p2'] as const) {
    if (randomLane[side] !== undefined) parsed[side] = parseLaneOption(randomLane[side], `${path}.${side}`);
  }
  return recordedRandomLane(parsed);
}

const parseLaneOption = oneOf<CourseLaneOption>({
  OFF: true,
  MIRROR: true,
  RANDOM: true,
  'R-RANDOM': true,
  'S-RANDOM': true,
  'lr2:S-RANDOM': true,
  'beatoraja:S-RANDOM': true,
  SPIRAL: true,
  'H-RANDOM': true,
  'ALL-SCR': true,
  'RANDOM-EX': true,
  'S-RANDOM-EX': true,
  'RANDOM+': true,
  RANDOM_PLAYABLE: true,
  S_RANDOM_PLAYABLE: true,
  CONVERGE: true,
  'lr2:CONVERGE': true,
  'beatoraja:CONVERGE': true,
  SCATTER: true,
  'SCATTER-CORRECTED': true,
  'S-RANDOM-CORRECTED': true,
  'CONVERGE-CORRECTED': true,
  'SYNCHRONIZE-RANDOM': true,
  'SYMMETRY-RANDOM': true,
});

type ReplayQuitEnd = Extract<ReplayEnd, { timeUs: number }>;
const QUIT_FIELDS: FieldNames<ReplayQuitEnd> = { reason: true, timeUs: true };
const COMPLETE_FIELDS: FieldNames<Exclude<ReplayEnd, ReplayQuitEnd>> = { reason: true };
const parseEndReason = oneOf<ReplayEnd['reason']>({
  complete: true,
  'complete-at-reversal': true,
  quit: true,
  'quit-after-reversal': true,
});

/** How the play ended: with the time it was given up, which no other end has. */
function parseReplayEnd(raw: unknown): ReplayEnd {
  const record = expectRecord(raw, 'play.end');
  const reason = parseEndReason(record.reason, 'play.end.reason');
  if (reason === 'complete' || reason === 'complete-at-reversal') {
    onlyKnownFields(record, 'play.end', COMPLETE_FIELDS);
    return { reason };
  }
  const end = onlyKnownFields<ReplayQuitEnd>(record, 'play.end', QUIT_FIELDS);
  return { reason, timeUs: expectFiniteNumber(end.timeUs, 'play.end.timeUs') };
}

function parseCustomJudge(raw: unknown, path: string): BeatorajaCustomJudge {
  const record = expectFields<BeatorajaCustomJudge>(raw, path, DEFAULT_BEATORAJA_CUSTOM_JUDGE);
  const judge = {} as BeatorajaCustomJudge;
  for (const field of Object.keys(DEFAULT_BEATORAJA_CUSTOM_JUDGE) as Array<keyof BeatorajaCustomJudge>) {
    const value = expectNonNegativeInteger(record[field], `${path}.${field}`);
    if (value !== clampCustomJudgeRate(field, value))
      throw new ReplayParseError(`${path}.${field}: outside the source range`);
    judge[field] = value;
  }
  return judge;
}

const CONTROL_INPUT_FIELDS: FieldNames<ReplayControlInputEvent> = {
  timeUs: true,
  action: true,
  button: true,
  code: true,
};

function parseControlInputs(value: unknown, listPath: string): ReplayControlInputEvent[] {
  if (!Array.isArray(value)) throw new ReplayParseError(`${listPath}: expected an array`);
  return value.map((entry, index) => {
    const path = `${listPath}[${index}]`;
    const record = expectFields<ReplayControlInputEvent>(entry, path, CONTROL_INPUT_FIELDS);
    const action = record.action;
    if (action !== 'down' && action !== 'up') throw new ReplayParseError(`${path}.action: expected 'down' | 'up'`);
    if (typeof record.button !== 'string' || record.button.length === 0) {
      throw new ReplayParseError(`${path}.button: expected a non-empty string`);
    }
    const event: ReplayControlInputEvent = {
      timeUs: expectFiniteNumber(record.timeUs, `${path}.timeUs`),
      action,
      button: record.button,
    };
    if (record.code !== undefined) {
      if (typeof record.code !== 'string' || record.code.length === 0) {
        throw new ReplayParseError(`${path}.code: expected a non-empty string`);
      }
      event.code = record.code;
    }
    return event;
  });
}

/** The player's nanasigroove selections: GOOD2BAD / GREAT2BAD, HELLJUDGE and a NOTES conversion, as a player chooses them. */
function parsePlayerChartPlayOptions(raw: unknown, path: string): PlayerChartPlayOptions {
  const options = expectRecord(raw, path);
  const parsed: PlayerChartPlayOptions = {};
  for (const [key, value] of Object.entries(options)) {
    if (key === 'judge' && (value === 'GOOD2BAD' || value === 'GREAT2BAD')) parsed.judge = value;
    else if (key === 'hellJudge' && value === true) parsed.hellJudge = true;
    else if (key === 'notes' && (value === 'DOUBLE' || value === 'COPY' || value === 'DBLCOPY')) parsed.notes = value;
    else throw new ReplayParseError(`${path}.${key}: unsupported value`);
  }
  return parsed;
}

const COURSE_KINDS: ReadonlySet<string> = new Set(['grade', 'expert', 'nonstop']);
const COURSE_GAUGE_SETS: ReadonlySet<string> = new Set(['lr2', '5k', '7k', '9k', '24k']);
const COURSE_JUDGE_CONSTRAINTS: ReadonlySet<string> = new Set(['no-good', 'no-great']);

const COURSE_CARRY_FIELDS: FieldNames<ReplayCourseCarry> = { gauges: true, gauge: true, combo: true, maxCombo: true };

function parseCourseStage(course: RawFields<ReplayCourseStage>): ReplayCourseStage {
  if (typeof course.kind !== 'string' || !COURSE_KINDS.has(course.kind)) {
    throw new ReplayParseError(`play.course.kind: expected 'grade' | 'expert' | 'nonstop'`);
  }
  const parsed: ReplayCourseStage = { kind: course.kind as RulesetCourseKind };
  if (course.gaugeSet !== undefined) {
    if (typeof course.gaugeSet !== 'string' || !COURSE_GAUGE_SETS.has(course.gaugeSet)) {
      throw new ReplayParseError(`play.course.gaugeSet: expected 'lr2' | '5k' | '7k' | '9k' | '24k'`);
    }
    parsed.gaugeSet = course.gaugeSet as CourseGaugeSet;
  }
  if (course.judge !== undefined) {
    if (typeof course.judge !== 'string' || !COURSE_JUDGE_CONSTRAINTS.has(course.judge)) {
      throw new ReplayParseError(`play.course.judge: expected 'no-good' | 'no-great'`);
    }
    parsed.judge = course.judge as CourseJudgeConstraint;
  }
  if (course.carryIn !== undefined) {
    const carry = expectFields<ReplayCourseCarry>(course.carryIn, 'play.course.carryIn', COURSE_CARRY_FIELDS);
    parsed.carryIn = {
      ...(carry.gauges !== undefined
        ? { gauges: parseGaugeValues(carry.gauges, 'play.course.carryIn.gauges', true) }
        : {}),
      gauge: expectFiniteNumber(carry.gauge, 'play.course.carryIn.gauge'),
      combo: expectNonNegativeInteger(carry.combo, 'play.course.carryIn.combo'),
      maxCombo: expectNonNegativeInteger(carry.maxCombo, 'play.course.carryIn.maxCombo'),
    };
  }
  if (course.rate !== undefined) parsed.rate = expectFiniteNumber(course.rate, 'play.course.rate');
  if (course.gaugeNotes !== undefined) parsed.gaugeNotes = parseGaugeNotes(course.gaugeNotes, 'play.course.gaugeNotes');
  return parsed;
}
