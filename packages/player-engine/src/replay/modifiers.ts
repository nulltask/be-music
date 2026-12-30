import { getPlayModeLayouts, type ChartPlayVariant } from '@be-music/chart-model';
import type { EffectiveBattleMode } from '../core/battle-mode.ts';
import type { LongNoteModifier } from '../core/long-note-modifier.ts';
import { LONG_NOTE_OVERRIDES, isLongNoteOverride, type LongNoteOverride } from '../core/long-note-override.ts';
import type { LR2ExtraLevel } from '../core/lr2-extra-lanes.ts';
import type { MineModifier } from '../core/mine-modifier.ts';
import type { ScrollModifier } from '../core/scroll-modifier.ts';
import type { SevenToNinePattern, SevenToNineType } from '../core/seven-to-nine.ts';
import type { GaugeAutoShift, GaugePick } from '../ruleset/gauge-type.ts';
import type { ReplayPlay } from './format.ts';
import {
  expectFields,
  expectFiniteNumber,
  expectNonNegativeInteger,
  expectPositiveNumber,
  expectRecord,
  numberFrom,
  oneOf,
  oneOfIntegers,
  onlyKnownFields,
  parseBoolean,
  ReplayParseError,
  type FieldNames,
} from './parse.ts';

// The options that change a play's chart, one value per option with everything the option recorded. An option that was
// off is absent, so there is one way to write it.

/** A value for the 1P side and one for the 2P side. */
export interface ReplaySides<Value> {
  p1: Value;
  p2: Value;
}

const SIDE_FIELDS: FieldNames<ReplaySides<unknown>> = { p1: true, p2: true };

export function parseSideSwitches(raw: unknown, path: string): ReplaySides<boolean> {
  const sides = expectFields<ReplaySides<boolean>>(raw, path, SIDE_FIELDS);
  return { p1: parseBoolean(sides.p1, `${path}.p1`), p2: parseBoolean(sides.p2, `${path}.p2`) };
}

type LongNoteRemoval = Extract<LongNoteModifier, 'LEGACY' | 'REMOVE'>;
type LongNoteAddition = Exclude<LongNoteModifier, 'OFF' | LongNoteRemoval>;

/**
 * The long-note modifier a play ran with. What it changed is on the notes: `ReplayNote.tailRemoved` for a tail it took,
 * `ReplayNote.generatedLongNote` for a long note it made.
 */
export type ReplayLongNoteModifier =
  | { modifier: LongNoteRemoval }
  /** `rate` is the share of the notes in reach it was set to lengthen, 0 to 1. */
  | { modifier: LongNoteAddition; rate: number };

const parseLongNoteModifierName = oneOf<Exclude<LongNoteModifier, 'OFF'>>({
  LEGACY: true,
  REMOVE: true,
  ADD_LN: true,
  ADD_CN: true,
  ADD_HCN: true,
  ADD_ALL: true,
});
const LONG_NOTE_REMOVAL_FIELDS: FieldNames<{ modifier: LongNoteRemoval }> = { modifier: true };
const LONG_NOTE_ADDITION_FIELDS: FieldNames<{ modifier: LongNoteAddition; rate: number }> = {
  modifier: true,
  rate: true,
};

export function parseLongNoteModifier(raw: unknown, path: string): ReplayLongNoteModifier {
  const record = expectRecord(raw, path);
  const modifier = parseLongNoteModifierName(record.modifier, `${path}.modifier`);
  if (modifier === 'LEGACY' || modifier === 'REMOVE') {
    onlyKnownFields(record, path, LONG_NOTE_REMOVAL_FIELDS);
    return { modifier };
  }
  onlyKnownFields(record, path, LONG_NOTE_ADDITION_FIELDS);
  return { modifier, rate: numberFrom(0, 1)(record.rate, `${path}.rate`) };
}

/** The Long Note Override a play was set to. Each note it changed keeps its own mode in `ReplayNote.sourceLNMode`. */
export type ReplayLongNoteOverride = Exclude<LongNoteOverride, 'AUTO'>;

export function parseLongNoteOverride(raw: unknown, path: string): ReplayLongNoteOverride {
  if (!isLongNoteOverride(raw) || raw === 'AUTO')
    throw new ReplayParseError(
      `${path}: expected one of ${LONG_NOTE_OVERRIDES.filter((override) => override !== 'AUTO').join(' | ')}`,
    );
  return raw;
}

type MineAddition = Exclude<MineModifier, 'OFF' | 'REMOVE'>;

/** The mine modifier a play ran with. */
export type ReplayMineModifier =
  /** `removed` is how many mines the chart lost, which its notes no longer tell. */
  { modifier: 'REMOVE'; removed: number } | { modifier: MineAddition };

const parseMineModifierName = oneOf<Exclude<MineModifier, 'OFF'>>({
  REMOVE: true,
  ADD_RANDOM: true,
  ADD_NEAR: true,
  ADD_BLANK: true,
  NANASI_ADD: true,
});
const MINE_REMOVAL_FIELDS: FieldNames<Extract<ReplayMineModifier, { modifier: 'REMOVE' }>> = {
  modifier: true,
  removed: true,
};
const MINE_ADDITION_FIELDS: FieldNames<{ modifier: MineAddition }> = { modifier: true };

export function parseMineModifier(raw: unknown, path: string): ReplayMineModifier {
  const record = expectRecord(raw, path);
  const modifier = parseMineModifierName(record.modifier, `${path}.modifier`);
  if (modifier === 'REMOVE') {
    onlyKnownFields(record, path, MINE_REMOVAL_FIELDS);
    return { modifier, removed: expectNonNegativeInteger(record.removed, `${path}.removed`) };
  }
  onlyKnownFields(record, path, MINE_ADDITION_FIELDS);
  return { modifier };
}

/** A scroll speed from a time of the chart on. */
export interface ReplayScrollPoint {
  timeUs: number;
  speed: number;
}

type SoftLanding = Extract<ScrollModifier, 'SOFTLANDING-1' | 'SOFTLANDING-2'>;

/**
 * The scroll modifier a play ran with. The speeds an addition drew are in its `timeline`, in the order of the chart's
 * measures, whose first point is at 0. A STOP that takes time back can put a point earlier than the one before it.
 */
export type ReplayScrollModifier =
  /** `changed` tells whether the chart had a tempo change, a stop or a scroll change to take out. */
  | { modifier: 'REMOVE'; changed: boolean }
  /** Drawn every `section` measures, up to `rate` (0 to 1) away from the chart's own speed. */
  | { modifier: 'ADD'; section: number; rate: number; timeline: ReplayScrollPoint[] }
  | { modifier: SoftLanding; timeline: ReplayScrollPoint[] };

const parseScrollModifierName = oneOf<ReplayScrollModifier['modifier']>({
  REMOVE: true,
  ADD: true,
  'SOFTLANDING-1': true,
  'SOFTLANDING-2': true,
});
const SCROLL_REMOVAL_FIELDS: FieldNames<Extract<ReplayScrollModifier, { modifier: 'REMOVE' }>> = {
  modifier: true,
  changed: true,
};
const SCROLL_ADDITION_FIELDS: FieldNames<Extract<ReplayScrollModifier, { modifier: 'ADD' }>> = {
  modifier: true,
  section: true,
  rate: true,
  timeline: true,
};
const SOFT_LANDING_FIELDS: FieldNames<{ modifier: SoftLanding; timeline: ReplayScrollPoint[] }> = {
  modifier: true,
  timeline: true,
};
const SCROLL_POINT_FIELDS: FieldNames<ReplayScrollPoint> = { timeUs: true, speed: true };

export function parseScrollModifier(raw: unknown, path: string): ReplayScrollModifier {
  const record = expectRecord(raw, path);
  const modifier = parseScrollModifierName(record.modifier, `${path}.modifier`);
  if (modifier === 'REMOVE') {
    onlyKnownFields(record, path, SCROLL_REMOVAL_FIELDS);
    return { modifier, changed: parseBoolean(record.changed, `${path}.changed`) };
  }
  onlyKnownFields(record, path, modifier === 'ADD' ? SCROLL_ADDITION_FIELDS : SOFT_LANDING_FIELDS);
  const timeline = parseScrollTimeline(record.timeline, `${path}.timeline`);
  if (modifier !== 'ADD') return { modifier, timeline };
  return {
    modifier,
    section: numberFrom(1, 1024, expectNonNegativeInteger)(record.section, `${path}.section`),
    rate: numberFrom(0, 1)(record.rate, `${path}.rate`),
    timeline,
  };
}

function parseScrollTimeline(raw: unknown, path: string): ReplayScrollPoint[] {
  if (!Array.isArray(raw)) throw new ReplayParseError(`${path}: expected an array`);
  const timeline = raw.map((value, index): ReplayScrollPoint => {
    const point = expectFields<ReplayScrollPoint>(value, `${path}[${index}]`, SCROLL_POINT_FIELDS);
    const timeUs = expectFiniteNumber(point.timeUs, `${path}[${index}].timeUs`);
    if (!Number.isInteger(timeUs)) throw new ReplayParseError(`${path}[${index}].timeUs: expected an integer`);
    return { timeUs, speed: expectFiniteNumber(point.speed, `${path}[${index}].speed`) };
  });
  if (timeline[0]?.timeUs !== 0) throw new ReplayParseError(`${path}: expected a first point at 0`);
  return timeline;
}

/** beatoraja's 7 TO 9 a play ran with. */
export interface ReplaySevenToNine {
  pattern: Exclude<SevenToNinePattern, 0>;
  type: SevenToNineType;
  /**
   * The BPM whose 16th note is the shortest gap type 1 leaves between scratches on one lane (`hRandomThresholdBPM`); 0
   * sets no gap.
   */
  thresholdBPM: number;
  /** Whether the chart had seven keys to spread over nine lanes. The option leaves any other chart as it is. */
  applied: boolean;
}

const SEVEN_TO_NINE_FIELDS: FieldNames<ReplaySevenToNine> = {
  pattern: true,
  type: true,
  thresholdBPM: true,
  applied: true,
};
const parseSevenToNinePattern = oneOfIntegers<ReplaySevenToNine['pattern']>({
  1: true,
  2: true,
  3: true,
  4: true,
  5: true,
  6: true,
});
const parseSevenToNineType = oneOfIntegers<SevenToNineType>({ 0: true, 1: true, 2: true });

export function parseSevenToNine(raw: unknown, path: string): ReplaySevenToNine {
  const record = expectFields<ReplaySevenToNine>(raw, path, SEVEN_TO_NINE_FIELDS);
  return {
    pattern: parseSevenToNinePattern(record.pattern, `${path}.pattern`),
    type: parseSevenToNineType(record.type, `${path}.type`),
    thresholdBPM: expectFiniteNumber(record.thresholdBPM, `${path}.thresholdBPM`),
    applied: parseBoolean(record.applied, `${path}.applied`),
  };
}

/** The battle option a play ran with, as the chart took it. */
export interface ReplayBattle {
  mode: Exclude<EffectiveBattleMode, 'OFF'>;
  /** The play variant of the chart before the option. */
  sourceVariant: ChartPlayVariant;
  /** The tempo the chart was built at: SP TO DP picks lanes by the playing time between notes. */
  tempo: number;
  /** The sides whose scratches the option took as assisted when it built the chart. */
  assist: ReplaySides<boolean>;
  /** LR2 D-BATTLE: scratch objects stayed playable (LR2's hidden `randSC` command, buttons 12 + 13 at decide). */
  scratch?: true;
}

const BATTLE_FIELDS: FieldNames<ReplayBattle> = {
  mode: true,
  sourceVariant: true,
  tempo: true,
  assist: true,
  scratch: true,
};
const parseBattleMode = oneOf<ReplayBattle['mode']>({
  COUPLE: true,
  'SP-TO-DP': true,
  'D-BATTLE': true,
  BATTLE: true,
  'beatoraja:BATTLE': true,
  'dx:BATTLE': true,
  'BATTLE-AS': true,
  'TWO-PLAYER': true,
});

export function parseBattle(raw: unknown, path: string): ReplayBattle {
  const record = expectFields<ReplayBattle>(raw, path, BATTLE_FIELDS);
  const battle: ReplayBattle = {
    mode: parseBattleMode(record.mode, `${path}.mode`),
    sourceVariant: parsePlayVariant(record.sourceVariant, `${path}.sourceVariant`),
    tempo: expectPositiveNumber(record.tempo, `${path}.tempo`),
    assist: parseSideSwitches(record.assist, `${path}.assist`),
  };
  if (record.scratch !== undefined) {
    if (record.scratch !== true || battle.mode !== 'D-BATTLE')
      throw new ReplayParseError(`${path}.scratch: expected true on a D-BATTLE play`);
    battle.scratch = true;
  }
  return battle;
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

/** LR2's EXTRA mode a play ran with. */
export interface ReplayLR2Extra {
  level: LR2ExtraLevel;
  /** The tempo the chart was built at: the mode adds notes by the playing time between them. */
  tempo: number;
}

const LR2_EXTRA_FIELDS: FieldNames<ReplayLR2Extra> = { level: true, tempo: true };
const parseLR2ExtraLevel = oneOfIntegers<LR2ExtraLevel>({ 0: true, 1: true, 2: true });

export function parseLR2Extra(raw: unknown, path: string): ReplayLR2Extra {
  const record = expectFields<ReplayLR2Extra>(raw, path, LR2_EXTRA_FIELDS);
  return {
    level: parseLR2ExtraLevel(record.level, `${path}.level`),
    tempo: expectPositiveNumber(record.tempo, `${path}.tempo`),
  };
}

/**
 * LR2's mania chart generators as a play applied them: each rate (0 is off, else 10–100) and the seed every draw came
 * from. The rates and the seed rebuild the chart.
 */
export interface ReplayLR2Mania {
  addNotes: number;
  loudness: number;
  addLongNotes: number;
  addMines: number;
  seed: string;
}

const LR2_MANIA_FIELDS: FieldNames<ReplayLR2Mania> = {
  addNotes: true,
  loudness: true,
  addLongNotes: true,
  addMines: true,
  seed: true,
};
const parseLR2ManiaRate = numberFrom(0, 100, expectNonNegativeInteger);

export function parseLR2Mania(raw: unknown, path: string): ReplayLR2Mania {
  const { seed, ...rates } = expectFields<ReplayLR2Mania>(raw, path, LR2_MANIA_FIELDS);
  if (typeof seed !== 'string' || !/^\d{1,19}$/.test(seed))
    throw new ReplayParseError(`${path}.seed: expected a non-negative integer string`);
  const parsed: ReplayLR2Mania = {
    addNotes: parseLR2ManiaRate(rates.addNotes, `${path}.addNotes`),
    loudness: parseLR2ManiaRate(rates.loudness, `${path}.loudness`),
    addLongNotes: parseLR2ManiaRate(rates.addLongNotes, `${path}.addLongNotes`),
    addMines: parseLR2ManiaRate(rates.addMines, `${path}.addMines`),
    seed,
  };
  if (parsed.addNotes + parsed.loudness + parsed.addLongNotes + parsed.addMines === 0)
    throw new ReplayParseError(`${path}: expected at least one generator on`);
  return parsed;
}

/** beatoraja's EXTRA NOTE a play ran with. */
export interface ReplayExtraNotes {
  /** How many background sounds of one row it was set to put on lanes, 1 to 100. */
  depth: number;
  /** Whether they could go to the scratch lane. */
  scratch: boolean;
  /** Whether it put any on a lane: a chart can have none, or no free lane for them. */
  changed: boolean;
}

const EXTRA_NOTE_FIELDS: FieldNames<ReplayExtraNotes> = { depth: true, scratch: true, changed: true };

export function parseExtraNotes(raw: unknown, path: string): ReplayExtraNotes {
  const record = expectFields<ReplayExtraNotes>(raw, path, EXTRA_NOTE_FIELDS);
  return {
    depth: numberFrom(1, 100, expectNonNegativeInteger)(record.depth, `${path}.depth`),
    scratch: parseBoolean(record.scratch, `${path}.scratch`),
    changed: parseBoolean(record.changed, `${path}.changed`),
  };
}

/** The lane options as a replay records them: absent when neither side arranges its lanes. */
export function recordedRandomLane(randomLane: ReplayPlay['randomLane']): ReplayPlay['randomLane'] {
  const { p1 = 'OFF', p2 = 'OFF' } = randomLane ?? {};
  return p1 === 'OFF' && p2 === 'OFF' ? undefined : randomLane;
}

/** The gauge auto-shift as a replay records it: absent when the gauge does not shift. */
export function recordedGaugeAutoShift(policy: GaugeAutoShift | undefined): ReplayPlay['gaugeAutoShift'] {
  return policy === 'NONE' ? undefined : policy;
}

/** Whether two players shared the play (`TWO-PLAYER`, or a chart for two, `COUPLE`), each with a gauge of their own. */
export function isTwoPlayerReplay({ battle }: { readonly battle?: Pick<ReplayBattle, 'mode'> }): boolean {
  return battle?.mode === 'TWO-PLAYER' || battle?.mode === 'COUPLE';
}

/** The gauge a player of the play picked: the 2P player's own when it has one, else the play's. */
export function resolveReplayGaugePick(
  { gauge }: { readonly gauge: { readonly p1: GaugePick; readonly p2?: GaugePick } },
  player: 1 | 2 = 1,
): GaugePick {
  return player === 2 ? (gauge.p2 ?? gauge.p1) : gauge.p1;
}
