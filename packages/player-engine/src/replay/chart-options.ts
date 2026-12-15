import {
  CHART_JUDGE_MODIFIERS,
  CHART_NOTES_OPTIONS,
  CHART_RANDOM_OPTIONS,
  chartVisualOptionFieldsOf,
  isChartVisualOptionValue,
  resolveChartOptionsAt,
} from '@be-music/chart-model';
import type {
  ChartOptionProgram,
  ChartOptionState,
  ChartPlayOptionProgram,
  ChartPlayOptions,
} from '@be-music/chart-model';
import { expectRecord, ReplayParseError } from './parse.ts';

/**
 * Parse only supported effective profile fields, independently of current source-command compilation. Version 1 holds
 * HI-SPEED only; version 2 adds the HIDDEN, CHANGE-HS and CRAZY size / X-wave fields; version 3 adds M-SUDDEN, the
 * Y / XY / 3D waves and the other visual CRAZY fields. A recording that carries a field or value of a later version
 * than its own is rejected, so an old replay can never activate a family implemented after it.
 */
export function parseChartOptionProgram(raw: unknown): ChartOptionProgram {
  const program = expectRecord(raw, 'chart.chartOptions');
  if (Object.keys(program).some((key) => !['version', 'initial', 'cues'].includes(key)))
    throw new ReplayParseError('chart.chartOptions: unknown program field');
  if (program.version !== 1 && program.version !== 2 && program.version !== 3 && program.version !== 4)
    throw new ReplayParseError('chart.chartOptions.version: expected 1, 2, 3 or 4');
  const version = program.version;
  const visualVersion = version === 4 ? 3 : version;
  const visualFields = chartVisualOptionFieldsOf(visualVersion);
  const fields: readonly string[] = ['hiSpeed', ...visualFields, ...(version === 4 ? ['bgaMode'] : [])];
  const state = (rawState: unknown): ChartOptionState => {
    const value = expectRecord(rawState, 'chart.chartOptions state');
    if (Object.keys(value).some((key) => !fields.includes(key)))
      throw new ReplayParseError('chart.chartOptions: unknown effective state field');
    const parsed: ChartOptionState = {};
    if (value.hiSpeed !== undefined) {
      if (
        typeof value.hiSpeed !== 'number' ||
        !Number.isFinite(value.hiSpeed) ||
        value.hiSpeed < 0.25 ||
        value.hiSpeed > 100
      )
        throw new ReplayParseError('chart.chartOptions.hiSpeed: expected 0.25..100');
      parsed.hiSpeed = value.hiSpeed;
    }
    if (value.bgaMode !== undefined) {
      if (value.bgaMode !== 0 && value.bgaMode !== 1 && value.bgaMode !== 2)
        throw new ReplayParseError('chart.chartOptions.bgaMode: expected 0, 1 or 2');
      parsed.bgaMode = value.bgaMode;
    }
    for (const field of visualFields) {
      const fieldValue = value[field];
      if (fieldValue === undefined) continue;
      if (visualVersion === 1 || !isChartVisualOptionValue(field, fieldValue, visualVersion))
        throw new ReplayParseError(`chart.chartOptions.${field}: unknown value`);
      (parsed as Record<string, unknown>)[field] = fieldValue;
    }
    return parsed;
  };
  if (!Array.isArray(program.cues)) throw new ReplayParseError('chart.chartOptions.cues: expected an array');
  let previous = 0;
  return {
    version,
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
 * Parse a recorded chart gameplay program strictly. Version 2 carries the authored base speed; version 3 may carry it, and
 * reads the CRAZY gameplay options as nanasigroove does.
 */
export function parseChartPlayOptionProgram(raw: unknown): ChartPlayOptionProgram {
  const program = expectRecord(raw, 'chart.chartPlayOptions');
  if (Object.keys(program).some((key) => key !== 'version' && key !== 'options'))
    throw new ReplayParseError('chart.chartPlayOptions: unknown program field');
  const { version } = program;
  if (version !== 1 && version !== 2 && version !== 3)
    throw new ReplayParseError('chart.chartPlayOptions.version: expected 1, 2 or 3');
  const options = expectRecord(program.options, 'chart.chartPlayOptions.options');
  const parsed: ChartPlayOptions = {};
  for (const [key, value] of Object.entries(options)) {
    if (key === 'random' && (CHART_RANDOM_OPTIONS as readonly unknown[]).includes(value))
      parsed.random = value as ChartPlayOptions['random'];
    else if (key === 'judge' && (CHART_JUDGE_MODIFIERS as readonly unknown[]).includes(value))
      parsed.judge = value as ChartPlayOptions['judge'];
    else if (key === 'hellJudge' && value === true) parsed.hellJudge = true;
    else if (key === 'addMine' && value === true) parsed.addMine = true;
    else if (key === 'strictMine' && value === true) parsed.strictMine = true;
    else if (key === 'baseSpeed' && version !== 1 && (value === 1.2 || value === 1.5 || value === 2))
      parsed.baseSpeed = value;
    else if (key === 'notes' && (CHART_NOTES_OPTIONS as readonly unknown[]).includes(value))
      parsed.notes = value as ChartPlayOptions['notes'];
    else throw new ReplayParseError(`chart.chartPlayOptions.options.${key}: unsupported value`);
  }
  if (version === 2 && parsed.baseSpeed === undefined)
    throw new ReplayParseError('chart.chartPlayOptions.options.baseSpeed: required in version 2');
  return { version, options: parsed };
}
