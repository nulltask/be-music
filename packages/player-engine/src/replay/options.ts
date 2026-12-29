import { expectFields, expectRecord, ReplayParseError, type FieldNames } from './parse.ts';

/**
 * The options the player had picked that no field of the replay holds: what another player needs to look at the play as it
 * was, or to arrange a chart the same way. No result depends on them. An option a field does hold is not among them
 * ({@link RECORDED_OPTIONS}).
 */
export type ReplayOptionState = Record<string, string | number | boolean | null>;
/** An option change on the chart clock, including changes made while paused at the same chart time. */
export interface ReplayOptionChange {
  timeUs: number;
  values: ReplayOptionState;
}

/**
 * Where a replay holds each option that has a field of its own. A play is judged and classified by the field, so an option
 * state that named one too could say something else of the same play.
 */
const RECORDED_OPTIONS: Readonly<Record<string, string>> = {
  ...within('play', [
    'bmsonTotalMode',
    'gaugeAutoShift',
    'bottomShiftableGauge',
    'judgeAlgorithm',
    'lr2Gambol',
    'dpFlip',
    'longNoteOverride',
  ]),
  autoPlay: 'play.mode',
  ...within('play.gauge', ['gauge1P', 'gauge2P']),
  ...within('play.autoScratch', ['autoScratch1P', 'autoScratch2P']),
  ...within('play.randomLane', ['random1P', 'random2P']),
  ...within('play.customJudge', [
    'customJudge',
    'customJudgeKeyPerfectGreat',
    'customJudgeKeyGreat',
    'customJudgeKeyGood',
    'customJudgeScratchPerfectGreat',
    'customJudgeScratchGreat',
    'customJudgeScratchGood',
    'customJudgeLongNoteMargin',
  ]),
  ...within('play.playerChartPlayOptions', ['crazyJudge', 'crazyHellJudge', 'crazyNotes']),
  ...within('play.longNotes', ['longNoteModifier', 'longNoteRate']),
  ...within('play.mines', ['mineModifier', 'crazyAddMine']),
  ...within('play.scroll', ['scrollModifier', 'scrollSection', 'scrollRate']),
  ...within('play.battle', ['battleMode', 'dBattleScratch']),
  ...within('play.sevenToNine', ['sevenToNinePattern', 'sevenToNineType']),
  ...within('play.extraNotes', ['extraNoteDepth', 'extraNoteScratch']),
  ...within('play.lr2Extra', ['lr2ExtraMode', 'lr2ExtraLevel']),
  ...within('play.lr2Mania', ['lr2AddNotes', 'lr2Loudness', 'lr2AddLongNotes', 'lr2AddMines']),
  ...within('play.view', ['hiSpeed', 'hsFix', 'bpmGuide']),
};

function within(place: string, options: readonly string[]): Record<string, string> {
  return Object.fromEntries(options.map((option) => [option, place]));
}

/** PRACTICE records no replay, so a replay names none of its options. */
function isPracticeOption(option: string): boolean {
  return option.startsWith('practice');
}

/** The options of `picked` a replay records as they are: those no other field of it holds. */
export function selectReplayOptions(picked: Readonly<ReplayOptionState>): ReplayOptionState {
  return Object.fromEntries(
    Object.entries(picked).filter(([option]) => !Object.hasOwn(RECORDED_OPTIONS, option) && !isPracticeOption(option)),
  );
}

/** Reads an option snapshot. The names are open: a host records its own options in it. */
export function parseReplayOptionState(raw: unknown, path = 'play.options'): ReplayOptionState {
  const object = expectRecord(raw, path);
  const entries = Object.entries(object);
  for (const [key, value] of entries) {
    if (Object.hasOwn(RECORDED_OPTIONS, key))
      throw new ReplayParseError(`${path}.${key}: recorded in ${RECORDED_OPTIONS[key]}`);
    if (isPracticeOption(key)) throw new ReplayParseError(`${path}.${key}: a replay is not of a practice play`);
    if (
      value === null ||
      typeof value === 'string' ||
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value))
    )
      continue;
    throw new ReplayParseError(`${path}.${key}: expected a string, finite number, boolean or null`);
  }
  return Object.fromEntries(entries) as ReplayOptionState;
}

const OPTION_CHANGE_FIELDS: FieldNames<ReplayOptionChange> = { timeUs: true, values: true };

/**
 * Reads a nondecreasing option timeline, preserving the order of edits made at one timestamp. Times are negative before
 * the chart's second 0, in a play that starts before its chart.
 */
export function parseReplayOptionChanges(raw: unknown, path = 'play.optionChanges'): ReplayOptionChange[] {
  if (!Array.isArray(raw)) throw new ReplayParseError(`${path}: expected an array`);
  let previous = -Infinity;
  return raw.map((value, index) => {
    const entry = expectFields<ReplayOptionChange>(value, `${path}[${index}]`, OPTION_CHANGE_FIELDS);
    const timeUs = entry.timeUs;
    if (typeof timeUs !== 'number' || !Number.isSafeInteger(timeUs) || timeUs < previous)
      throw new ReplayParseError(`${path}[${index}].timeUs: expected nondecreasing integer microseconds`);
    previous = timeUs;
    return { timeUs, values: parseReplayOptionState(entry.values, `${path}[${index}].values`) };
  });
}

/** Reconstructs option values at a chart time; also used after seeking backwards. */
export function resolveReplayOptionsAt(
  initial: Readonly<ReplayOptionState> | undefined,
  changes: readonly ReplayOptionChange[] | undefined,
  timeUs: number,
): ReplayOptionState {
  let state = { ...initial };
  for (const change of changes ?? []) {
    if (change.timeUs > timeUs) break;
    state = { ...state, ...change.values };
  }
  return state;
}

/** Only values that changed, without mutating or retaining the caller's snapshot. */
export function diffReplayOptions(
  previous: Readonly<ReplayOptionState>,
  next: Readonly<ReplayOptionState>,
): ReplayOptionState | undefined {
  // A live play diffs its options every frame: a plain loop, allocating only when something changed.
  let changed: ReplayOptionState | undefined;
  for (const key of Object.keys(next)) {
    const value = next[key];
    if (Object.hasOwn(previous, key) && previous[key] === value) continue;
    (changed ??= {})[key] = value;
  }
  return changed;
}
