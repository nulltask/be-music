import { isDeepStrictEqual } from 'node:util';

export type EventKind =
  | 'object'
  | 'layout'
  | 'note'
  | 'input'
  | 'state'
  | 'judgment'
  | 'gauge'
  | 'audio'
  | 'visual'
  | 'condition'
  | 'choice';
export interface Observation {
  kind: EventKind;
  timeUs: number;
  data: unknown;
}

export interface Difference {
  index: number;
  reason: 'missing' | 'extra' | 'structure' | 'time';
  expected?: Observation;
  actual?: Observation;
}

// Only the timestamp gets a tolerance. Compare in recorded order, including ties.
export function differences(
  expected: readonly Observation[],
  actual: readonly Observation[],
  toleranceUs: Partial<Record<EventKind, number>> = {},
): Difference[] {
  const result: Difference[] = [];
  for (const limit of Object.values(toleranceUs))
    if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError('Invalid tolerance in microseconds');
  for (let index = 0; index < Math.max(expected.length, actual.length); index++) {
    const left = expected[index],
      right = actual[index];
    for (const event of [left, right])
      if (event && !Number.isSafeInteger(event.timeUs)) throw new RangeError('Invalid timestamp at event ' + index);
    if (!left) result.push({ index, reason: 'extra', actual: right });
    else if (!right) result.push({ index, reason: 'missing', expected: left });
    else if (left.kind !== right.kind || !isDeepStrictEqual(left.data, right.data))
      result.push({ index, reason: 'structure', expected: left, actual: right });
    else if (Math.abs(left.timeUs - right.timeUs) > (toleranceUs[left.kind] ?? 0))
      result.push({ index, reason: 'time', expected: left, actual: right });
  }
  return result;
}

export function compareReference(
  reference: Observation[],
  baseline: Observation[],
  actual: Observation[],
  toleranceUs: Partial<Record<EventKind, number>>,
) {
  const previous = differences(reference, baseline, toleranceUs);
  const native = differences(reference, actual, toleranceUs);
  const changes = differences(baseline, actual);
  const status = !native.length
    ? previous.length
      ? 'resolved'
      : 'match'
    : !previous.length
      ? 'regression'
      : changes.length
        ? 'changed'
        : 'known';
  return { status, native, changes };
}
