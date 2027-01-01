import {
  CHART_JUDGE_MODIFIERS,
  CHART_NOTES_OPTIONS,
  CHART_OPTION_PROGRAM_VERSION,
  CHART_PLAY_OPTION_PROGRAM_VERSION,
  CHART_RANDOM_OPTIONS,
  CHART_VISUAL_OPTION_FIELDS,
  isChartVisualOptionValue,
  resolveChartOptionsAt,
} from '@be-music/chart-model';
import type {
  ChartOptionProgram,
  ChartOptionState,
  ChartPlayOptionProgram,
  ChartPlayOptions,
  ChartVisualOptionField,
} from '@be-music/chart-model';
import { expectRecord, ReplayParseError } from './parse.ts';

/**
 * What a replay may hold in each field of a state that is not a visual option. `CHART_VISUAL_OPTION_FIELDS` lists those,
 * so a field added to `ChartOptionState` does not compile until one of the two reads it.
 */
const CHART_DISPLAY_OPTION_VALUES: {
  readonly [Field in Exclude<keyof ChartOptionState, ChartVisualOptionField>]: {
    readonly expected: string;
    readonly accepts: (value: unknown) => boolean;
  };
} = {
  hiSpeed: { expected: '0.25..100', accepts: (value) => typeof value === 'number' && value >= 0.25 && value <= 100 },
  bgaMode: { expected: '0, 1 or 2', accepts: (value) => value === 0 || value === 1 || value === 2 },
};
const CHART_OPTION_FIELDS: readonly string[] = [
  ...Object.keys(CHART_DISPLAY_OPTION_VALUES),
  ...CHART_VISUAL_OPTION_FIELDS,
];

/**
 * Parse only supported effective fields, independently of current source-command compilation. A program of another
 * version, or with a field or value this build does not know, is rejected.
 */
export function parseChartOptionProgram(raw: unknown): ChartOptionProgram {
  const program = expectRecord(raw, 'chart.chartOptions');
  if (Object.keys(program).some((key) => !['version', 'initial', 'cues'].includes(key)))
    throw new ReplayParseError('chart.chartOptions: unknown program field');
  if (program.version !== CHART_OPTION_PROGRAM_VERSION)
    throw new ReplayParseError(`chart.chartOptions.version: unsupported version ${JSON.stringify(program.version)}`);
  const state = (rawState: unknown): ChartOptionState => {
    const value = expectRecord(rawState, 'chart.chartOptions state');
    if (Object.keys(value).some((key) => !CHART_OPTION_FIELDS.includes(key)))
      throw new ReplayParseError('chart.chartOptions: unknown effective state field');
    const parsed: Record<string, unknown> = {};
    for (const [field, { expected, accepts }] of Object.entries(CHART_DISPLAY_OPTION_VALUES)) {
      const fieldValue = value[field];
      if (fieldValue === undefined) continue;
      if (!accepts(fieldValue)) throw new ReplayParseError(`chart.chartOptions.${field}: expected ${expected}`);
      parsed[field] = fieldValue;
    }
    for (const field of CHART_VISUAL_OPTION_FIELDS) {
      const fieldValue = value[field];
      if (fieldValue === undefined) continue;
      if (!isChartVisualOptionValue(field, fieldValue))
        throw new ReplayParseError(`chart.chartOptions.${field}: unknown value`);
      parsed[field] = fieldValue;
    }
    return parsed as ChartOptionState;
  };
  if (!Array.isArray(program.cues)) throw new ReplayParseError('chart.chartOptions.cues: expected an array');
  let previous = 0;
  return {
    version: CHART_OPTION_PROGRAM_VERSION,
    initial: state(program.initial),
    cues: program.cues.map((rawCue) => {
      const cue = expectRecord(rawCue, 'chart.chartOptions cue');
      if (Object.keys(cue).some((key) => key !== 'timeUs' && key !== 'state'))
        throw new ReplayParseError('chart.chartOptions: unknown cue field');
      if (typeof cue.timeUs !== 'number' || !Number.isSafeInteger(cue.timeUs) || cue.timeUs < previous)
        throw new ReplayParseError('chart.chartOptions.timeUs: expected nondecreasing nonnegative safe integer');
      previous = cue.timeUs;
      return { timeUs: cue.timeUs, state: state(cue.state) };
    }),
  };
}

/** Retain only one stage's played ownership window on its offset-relative (already FIT-scaled) replay clock. */
export function shiftChartOptionProgram(
  program: ChartOptionProgram,
  window: { windowStartUs: number; windowEndUs?: number; offsetUs: number },
): ChartOptionProgram {
  const startUs = Math.max(0, window.windowStartUs - window.offsetUs);
  const courseStartUs = Math.max(window.windowStartUs, window.offsetUs);
  const seed = resolveChartOptionsAt(program, courseStartUs);
  const cues = program.cues
    .filter((cue) => cue.timeUs > courseStartUs && cue.timeUs < (window.windowEndUs ?? Infinity))
    .map((cue) => ({ timeUs: cue.timeUs - window.offsetUs, state: { ...cue.state } }));
  if (startUs > 0) cues.unshift({ timeUs: startUs, state: seed });
  const endUs = window.windowEndUs === undefined ? undefined : window.windowEndUs - window.offsetUs;
  if (endUs !== undefined && endUs >= startUs) cues.push({ timeUs: endUs, state: {} });
  return { version: program.version, initial: startUs === 0 ? seed : {}, cues };
}

/**
 * The values of each gameplay option a replay may hold. A replay holds the options of its play whole, so an option added
 * to `ChartPlayOptions` does not compile until this table reads it.
 */
const CHART_PLAY_OPTION_VALUES: {
  readonly [Option in keyof Required<ChartPlayOptions>]: ReadonlyArray<NonNullable<ChartPlayOptions[Option]>>;
} = {
  random: CHART_RANDOM_OPTIONS,
  judge: CHART_JUDGE_MODIFIERS,
  hellJudge: [true],
  addMine: [true],
  notes: CHART_NOTES_OPTIONS,
  baseSpeed: [1.2, 1.5, 2],
  strictMine: [true],
};

/** Parse a recorded chart gameplay program strictly. A program of another version is rejected. */
export function parseChartPlayOptionProgram(raw: unknown): ChartPlayOptionProgram {
  const program = expectRecord(raw, 'chart.chartPlayOptions');
  if (Object.keys(program).some((key) => key !== 'version' && key !== 'options'))
    throw new ReplayParseError('chart.chartPlayOptions: unknown program field');
  if (program.version !== CHART_PLAY_OPTION_PROGRAM_VERSION)
    throw new ReplayParseError(
      `chart.chartPlayOptions.version: unsupported version ${JSON.stringify(program.version)}`,
    );
  const options = expectRecord(program.options, 'chart.chartPlayOptions.options');
  for (const [key, value] of Object.entries(options)) {
    const values: readonly unknown[] = Object.hasOwn(CHART_PLAY_OPTION_VALUES, key)
      ? CHART_PLAY_OPTION_VALUES[key as keyof ChartPlayOptions]
      : [];
    if (!values.includes(value)) throw new ReplayParseError(`chart.chartPlayOptions.options.${key}: unsupported value`);
  }
  return { version: CHART_PLAY_OPTION_PROGRAM_VERSION, options: { ...options } as ChartPlayOptions };
}
