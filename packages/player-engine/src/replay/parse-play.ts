import {
  getPlayModeLayouts,
  type ChartPlayVariant,
  type PlayerChartPlayOptions,
  type ScrollTimelinePoint,
} from '@be-music/chart-model';
import type { EffectiveBattleMode } from '../core/battle-mode.ts';
import type { CourseLaneOption } from '../course/stage-rules.ts';
import type { LongNoteModifier } from '../core/long-note-modifier.ts';
import { isLongNoteOverride, LONG_NOTE_OVERRIDES } from '../core/long-note-override.ts';
import type { MineModifier } from '../core/mine-modifier.ts';
import { isSoftLanding, type ScrollModifier } from '../core/scroll-modifier.ts';
import { BEATORAJA_RULES } from '../ruleset/beatoraja-rules.ts';
import type { BmsonTotalMode } from '../ruleset/bmson-total.ts';
import type { CourseGaugeSet, CourseJudgeConstraint, RulesetCourseKind } from '../ruleset/course.ts';
import {
  clampCustomJudgeRate,
  DEFAULT_BEATORAJA_CUSTOM_JUDGE,
  type BeatorajaCustomJudge,
} from '../ruleset/custom-judge.ts';
import { isRulesetId, RULESET_IDS } from '../ruleset/definitions.ts';
import {
  GAUGE_TYPES,
  isGaugePick,
  type GaugeAutoShift,
  type GaugePick,
  type GaugeShiftBottom,
} from '../ruleset/gauge-type.ts';
import { LONG_NOTE_SEMANTICS } from './format.ts';
import type { ReplayControlInputEvent, ReplayCourseCarry, ReplayCourseStage, ReplayPlay } from './format.ts';
import type { ReplayEnd } from './end.ts';
import { parseReplayAnalogScratch, parseReplayInputSources } from './input-sources.ts';
import { parseReplayOptionChanges, parseReplayOptionState } from './options.ts';
import {
  expectFields,
  expectFiniteNumber,
  expectNonNegativeInteger,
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

function numberFrom(first: number, last: number, parse: FieldParser<number> = expectFiniteNumber): FieldParser<number> {
  return (raw, path) => {
    const value = parse(raw, path);
    if (value < first || value > last) throw new ReplayParseError(`${path}: expected ${first}..${last}`);
    return value;
  };
}

function parsePositiveNumber(raw: unknown, path: string): number {
  const value = expectFiniteNumber(raw, path);
  if (!(value > 0)) throw new ReplayParseError(`${path}: expected a positive number`);
  return value;
}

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
  dpFlip: parseBoolean,
  gauge2P: parseGaugePick,
  judgeWindowOverrideMs: expectFiniteNumber,
  judgeRuleset: (raw, path) => {
    if (!isRulesetId(raw))
      throw new ReplayParseError(`${path}: expected ${RULESET_IDS.map((id) => `'${id}'`).join(' | ')}`);
    return raw;
  },
  randomDraws: parseRandomDraws,
  endOnFailure: parseSwitch,
  bmsonTotalMode: oneOf<BmsonTotalMode>({ beatoraja: true, spec: true }),
  bottomShiftableGauge: oneOf<GaugeShiftBottom>({ 'ASSIST-EASY': true, EASY: true, GROOVE: true }),
  gaugeAutoShift: oneOf<GaugeAutoShift>({
    NONE: true,
    CONTINUE: true,
    SURVIVAL_TO_GROOVE: true,
    BEST_CLEAR: true,
    SELECT_TO_UNDER: true,
  }),
  course: (raw, path) => parseCourseStage(expectFields<ReplayCourseStage>(raw, path, COURSE_STAGE_FIELDS)),
  openingMeasureUs: parsePositiveNumber,
  tempo: (raw, path) => {
    const tempo = parsePositiveNumber(raw, path);
    return tempo === 1 ? undefined : tempo;
  },
  tempoChanges: unlessEmpty(parseReplayTempoChanges),
  view: parseReplayViewState,
  viewChanges: unlessEmpty(parseReplayViewChanges),
  controlInputs: unlessEmpty(parseControlInputs),
  lr2Gambol: oneOfIntegers<1 | 2>({ 1: true, 2: true }),
  judgeAlgorithm: oneOf<NonNullable<ReplayPlay['judgeAlgorithm']>>({ combo: true, duration: true, lowest: true }),
  customJudge: parseCustomJudge,
  scrollModifier: oneOf<ScrollModifier>({
    OFF: true,
    REMOVE: true,
    ADD: true,
    'SOFTLANDING-1': true,
    'SOFTLANDING-2': true,
  }),
  scrollSection: numberFrom(1, 1024, expectNonNegativeInteger),
  scrollRate: numberFrom(0, 1),
  scrollModifierTimeline: parseScrollModifierTimeline,
  scrollModifierChanged: parseBoolean,
  playerChartPlayOptions: parsePlayerChartPlayOptions,
  mineModifier: oneOf<MineModifier>({
    OFF: true,
    REMOVE: true,
    ADD_RANDOM: true,
    ADD_NEAR: true,
    ADD_BLANK: true,
    NANASI_ADD: true,
  }),
  mineModifierChangeCount: expectNonNegativeInteger,
  sevenToNinePattern: oneOfIntegers<NonNullable<ReplayPlay['sevenToNinePattern']>>({
    0: true,
    1: true,
    2: true,
    3: true,
    4: true,
    5: true,
    6: true,
  }),
  sevenToNineType: oneOfIntegers<NonNullable<ReplayPlay['sevenToNineType']>>({ 0: true, 1: true, 2: true }),
  sevenToNineThresholdBPM: expectFiniteNumber,
  sevenToNineApplied: parseBoolean,
  battleMode: oneOf<EffectiveBattleMode>({
    OFF: true,
    COUPLE: true,
    'SP-TO-DP': true,
    'D-BATTLE': true,
    BATTLE: true,
    'beatoraja:BATTLE': true,
    'dx:BATTLE': true,
    'BATTLE-AS': true,
    'TWO-PLAYER': true,
  }),
  battleSourceVariant: parsePlayVariant,
  battleTempo: parsePositiveNumber,
  battleAssist1P: parseBoolean,
  battleAssist2P: parseBoolean,
  dBattleScratch: parseBoolean,
  battleChangedObjectCount: expectNonNegativeInteger,
  battleDroppedObjectCount: expectNonNegativeInteger,
  lr2Mania: parseLR2Mania,
  lr2ExtraMode: parseBoolean,
  lr2ExtraLevel: oneOfIntegers<NonNullable<ReplayPlay['lr2ExtraLevel']>>({ 0: true, 1: true, 2: true }),
  lr2ExtraEffectiveLevel: oneOfIntegers<NonNullable<ReplayPlay['lr2ExtraLevel']>>({ 0: true, 1: true, 2: true }),
  lr2ExtraConvertedObjectCount: expectNonNegativeInteger,
  lr2ExtraTempo: parsePositiveNumber,
  extraNoteDepth: numberFrom(0, 100, expectNonNegativeInteger),
  extraNoteScratch: parseBoolean,
  extraNoteChangeCount: expectNonNegativeInteger,
  longNoteRate: numberFrom(0, 1),
  longNoteModifierChangeCount: expectNonNegativeInteger,
  longNoteModifier: oneOf<LongNoteModifier>({
    OFF: true,
    LEGACY: true,
    REMOVE: true,
    ADD_LN: true,
    ADD_CN: true,
    ADD_HCN: true,
    ADD_ALL: true,
  }),
  longNoteOverride: (raw, path) => {
    if (!isLongNoteOverride(raw))
      throw new ReplayParseError(`${path}: expected one of ${LONG_NOTE_OVERRIDES.join(' | ')}`);
    return raw;
  },
  longNoteOverrideChangeCount: expectNonNegativeInteger,
  autoScratch1P: parseBoolean,
  autoScratch2P: parseBoolean,
  anyKey: parseBoolean,
  options: parseReplayOptionState,
  optionChanges: parseReplayOptionChanges,
  native: parseNativeSettings,
};

/** Every field of a replay's `play`: the optional ones by their readers, and those every play has. */
const PLAY_FIELDS: { readonly [Field in keyof ReplayPlay]-?: unknown } = {
  ...OPTIONAL_PLAY_FIELDS,
  inputSources: true,
  mode: true,
  autoScratch: true,
  gauge: true,
  end: true,
  longNoteSemantics: true,
  beatorajaRules: true,
};

/** The `play` section of a replay file. */
export function parseReplayPlay(record: Record<string, unknown>): ReplayPlay {
  const play = record as RawFields<ReplayPlay>;
  const { mode } = play;
  if (mode !== 'manual' && mode !== 'auto') throw new ReplayParseError(`play.mode: expected 'manual' | 'auto'`);
  const gauge = parseGaugePick(play.gauge, 'play.gauge');
  if (play.inputSources === undefined) {
    throw new ReplayParseError('play.inputSources: required');
  }
  if (play.longNoteSemantics !== LONG_NOTE_SEMANTICS) {
    throw new ReplayParseError(
      `play.longNoteSemantics: unsupported revision ${JSON.stringify(play.longNoteSemantics)}`,
    );
  }
  if (play.beatorajaRules !== BEATORAJA_RULES) {
    throw new ReplayParseError(`play.beatorajaRules: unsupported release ${JSON.stringify(play.beatorajaRules)}`);
  }
  // After the revisions: a play of other rules is refused by their name, not by a field that came with them.
  onlyKnownFields<ReplayPlay>(record, 'play', PLAY_FIELDS);
  const parsed: ReplayPlay = {
    inputSources: parseReplayInputSources(play.inputSources),
    mode,
    autoScratch: parseBoolean(play.autoScratch, 'play.autoScratch'),
    gauge,
    end: parseReplayEnd(play.end),
    longNoteSemantics: LONG_NOTE_SEMANTICS,
    beatorajaRules: BEATORAJA_RULES,
  };
  for (const field of Object.keys(OPTIONAL_PLAY_FIELDS) as OptionalPlayField[]) {
    if (play[field] === undefined) continue;
    const value = OPTIONAL_PLAY_FIELDS[field](play[field], `play.${field}`);
    if (value !== undefined) Object.assign(parsed, { [field]: value });
  }
  assertScrollModifier(parsed);
  return parsed;
}

/** A scroll modifier that draws or adds speeds needs what it did recorded with it. */
function assertScrollModifier({
  scrollModifier,
  scrollSection,
  scrollRate,
  scrollModifierTimeline: timeline,
}: ReplayPlay): void {
  if (scrollModifier === 'ADD' && (scrollSection === undefined || scrollRate === undefined || !timeline?.length))
    throw new ReplayParseError('play.scrollModifier: ADD requires section, rate and an effective timeline');
  if (isSoftLanding(scrollModifier) && !timeline?.length)
    throw new ReplayParseError('play.scrollModifier: SOFTLANDING requires an effective timeline');
  if ((scrollModifier === 'ADD' || isSoftLanding(scrollModifier)) && timeline?.[0]?.beat !== 0)
    throw new ReplayParseError('play.scrollModifierTimeline: expected initial beat zero');
}

type ReplayRandomLane = NonNullable<ReplayPlay['randomLane']>;
const RANDOM_LANE_FIELDS: FieldNames<ReplayRandomLane> = { p1: true, p2: true };

function parseRandomLane(raw: unknown, path: string): ReplayRandomLane {
  const randomLane = expectFields<ReplayRandomLane>(raw, path, RANDOM_LANE_FIELDS);
  const parsed: ReplayRandomLane = {};
  for (const side of ['p1', 'p2'] as const) {
    if (randomLane[side] !== undefined) parsed[side] = parseLaneOption(randomLane[side], `${path}.${side}`);
  }
  return parsed;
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

const SCROLL_POINT_FIELDS: FieldNames<ScrollTimelinePoint> = { beat: true, speed: true };

function parseScrollModifierTimeline(raw: unknown, path: string): ScrollTimelinePoint[] {
  if (!Array.isArray(raw)) throw new ReplayParseError(`${path}: expected an array`);
  let previous = 0;
  return raw.map((value, index) => {
    const point = expectFields<ScrollTimelinePoint>(value, `${path}[${index}]`, SCROLL_POINT_FIELDS);
    const beat = expectFiniteNumber(point.beat, `${path}[${index}].beat`);
    const speed = expectFiniteNumber(point.speed, `${path}[${index}].speed`);
    if (beat < previous) throw new ReplayParseError(`${path}: expected ordered non-negative beats`);
    previous = beat;
    return { beat, speed };
  });
}

function parsePlayVariant(raw: unknown, path: string): ChartPlayVariant {
  try {
    if (typeof raw === 'string' && getPlayModeLayouts(raw as ChartPlayVariant).some(({ variant }) => variant === raw))
      return raw as ChartPlayVariant;
  } catch {
    // Numeric generic variants outside the supported domain are malformed replay input.
  }
  throw new ReplayParseError(`${path}: unknown play variant`);
}

function parseNativeSettings(raw: unknown, path: string): NonNullable<ReplayPlay['native']> {
  const native: NonNullable<ReplayPlay['native']> = {};
  for (const [key, value] of Object.entries(expectRecord(raw, path))) {
    if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
      native[key] = value;
  }
  return native;
}

const CONTROL_INPUT_FIELDS: FieldNames<ReplayControlInputEvent> = {
  seq: true,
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
      seq: expectFiniteNumber(record.seq, `${path}.seq`),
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

/**
 * LR2's mania chart generators as a play applied them: each rate (0 is off, else 10–100), the seed every draw came
 * from, and what each generator changed. The rates and the seed rebuild the chart; the counts check that they did.
 */
export interface ReplayLR2Mania {
  addNotes: number;
  loudness: number;
  addLongNotes: number;
  addMines: number;
  seed: string;
  changes: { addNotes: number; loudness: number; addLongNotes: number; addMines: number };
}

const LR2_MANIA_FIELDS = ['addNotes', 'loudness', 'addLongNotes', 'addMines'] as const;
const LR2_MANIA_CHANGE_FIELDS: FieldNames<ReplayLR2Mania['changes']> = {
  addNotes: true,
  loudness: true,
  addLongNotes: true,
  addMines: true,
};
const LR2_MANIA_RECORD_FIELDS: FieldNames<ReplayLR2Mania> = { ...LR2_MANIA_CHANGE_FIELDS, seed: true, changes: true };

function parseLR2Mania(value: unknown): ReplayLR2Mania {
  const record = expectFields<ReplayLR2Mania>(value, 'play.lr2Mania', LR2_MANIA_RECORD_FIELDS);
  const changes = expectFields<ReplayLR2Mania['changes']>(
    record.changes,
    'play.lr2Mania.changes',
    LR2_MANIA_CHANGE_FIELDS,
  );
  const rate = (field: (typeof LR2_MANIA_FIELDS)[number]): number => {
    const parsed = expectNonNegativeInteger(record[field], `play.lr2Mania.${field}`);
    if (parsed > 100) throw new ReplayParseError(`play.lr2Mania.${field}: expected 0..100`);
    return parsed;
  };
  if (typeof record.seed !== 'string' || !/^\d{1,19}$/.test(record.seed))
    throw new ReplayParseError('play.lr2Mania.seed: expected a non-negative integer string');
  const count = (field: (typeof LR2_MANIA_FIELDS)[number]): number =>
    expectNonNegativeInteger(changes[field], `play.lr2Mania.changes.${field}`);
  const parsed: ReplayLR2Mania = {
    addNotes: rate('addNotes'),
    loudness: rate('loudness'),
    addLongNotes: rate('addLongNotes'),
    addMines: rate('addMines'),
    seed: record.seed,
    changes: {
      addNotes: count('addNotes'),
      loudness: count('loudness'),
      addLongNotes: count('addLongNotes'),
      addMines: count('addMines'),
    },
  };
  if (LR2_MANIA_FIELDS.every((field) => parsed[field] === 0))
    throw new ReplayParseError('play.lr2Mania: expected at least one generator on');
  return parsed;
}
