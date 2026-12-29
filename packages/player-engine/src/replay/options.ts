import { expectFields, expectRecord, ReplayParseError, type FieldNames } from './parse.ts';

/** Lossless selected option values; effective chart/engine state remains in the replay's typed fields. */
export type ReplayOptionState = Record<string, string | number | boolean | null>;
/** An option change on the chart clock, including changes made while paused at the same chart time. */
export interface ReplayOptionChange {
  timeUs: number;
  values: ReplayOptionState;
}

/** Reads an option snapshot without coercing or dropping unknown source-specific option names. */
export function parseReplayOptionState(raw: unknown, path = 'play.options'): ReplayOptionState {
  const object = expectRecord(raw, path);
  const entries = Object.entries(object);
  for (const [key, value] of entries) {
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
