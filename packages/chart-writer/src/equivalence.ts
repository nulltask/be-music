import { compareEvents, sortEvents } from '@be-music/chart-model';
import {
  normalizeChannel,
  type BMSObjectLineEntry,
  type BMSSourceLineEntry,
  type BeMusicEvent,
  type BeMusicJSON,
  type BeMusicMeasure,
} from '@be-music/chart-source';

/**
 * How the fields that are not compared as plain values are compared. Every other field counts as it is, one added to a
 * chart type later too: a chart that differs in it is then written from its fields, where a list of the fields to compare
 * would let the text preserved from the file win and undo the edit without a word.
 */
type FieldComparisons<Source> = {
  readonly [Key in keyof Source]?: (left: Source[Key], right: Source[Key]) => boolean;
};

/** For a field that says nothing about the text a chart is written as; the comment beside it says why. */
const notCompared = (): boolean => true;

export function areFieldsEqual<Source extends object>(
  left: Source,
  right: Source,
  comparisons: FieldComparisons<Source> = {},
): boolean {
  // By index and without a closure: a chart has some thousand objects, each compared field by field.
  const leftKeys = Object.keys(left) as Array<keyof Source>;
  for (let index = 0; index < leftKeys.length; index += 1)
    if (!isFieldEqual(leftKeys[index]!, left, right, comparisons)) return false;
  const rightKeys = Object.keys(right) as Array<keyof Source>;
  for (let index = 0; index < rightKeys.length; index += 1) {
    const key = rightKeys[index]!;
    if (!(key in left) && !isFieldEqual(key, left, right, comparisons)) return false;
  }
  return true;
}

function isFieldEqual<Source extends object>(
  key: keyof Source,
  left: Source,
  right: Source,
  comparisons: FieldComparisons<Source>,
): boolean {
  // A value is itself, however it is compared.
  return left[key] === right[key] || (comparisons[key] ?? areValuesEqual)(left[key], right[key]);
}

/** Whether two field values are the same. A list or a map without entries is the same as none. */
export function areValuesEqual(left: unknown, right: unknown): boolean {
  return left === right || (isEmptyValue(left) && isEmptyValue(right)) || areJSONValuesEqual(left, right);
}

export function isEmptyValue(value: unknown): boolean {
  if (value === undefined) return true;
  if (value === null || typeof value !== 'object') return false;
  return Array.isArray(value) ? value.length === 0 : Object.values(value).every((item) => item === undefined);
}

export function areEventBmsonExtensionsEqual(left: BeMusicEvent['bmson'], right: BeMusicEvent['bmson']): boolean {
  return areValuesEqual(left, right);
}

/**
 * Whether two objects are the same place, channel and value. `compareEvents` alone does not tell: for BPM, STOP, SCROLL
 * and SPEED objects it compares the order of their lines, which differs between two files of one chart, and no values.
 */
export function areObjectsEqual(left: BeMusicEvent, right: BeMusicEvent): boolean {
  if (left.value !== right.value) return false;
  if (compareEvents(left, right) === 0) return true;
  // The lines can only be what tells them apart when they are not the same one.
  return (
    left.bmsLineOrder !== right.bmsLineOrder && compareEvents(withoutLineOrder(left), withoutLineOrder(right)) === 0
  );
}

function withoutLineOrder(event: BeMusicEvent): BeMusicEvent {
  return event.bmsLineOrder === undefined ? event : { ...event, bmsLineOrder: undefined };
}

/** What two charts of any format are compared by; `preservation` is the text of one format, so its writer adds it. */
const CHART_COMPARISONS: FieldComparisons<BeMusicJSON> = {
  format: notCompared,
  // Be-Music JSON keeps the text of a chart read from a file under another `sourceFormat`.
  sourceFormat: notCompared,
  // Warnings about the file that was read.
  diagnostics: notCompared,
  measures: areMeasuresEqual,
  events: areEventsEqual,
  bms: areBMSExtensionsEqual,
  bmson: areBmsonExtensionsEqual,
};

export function areBMSChartsEquivalent(left: BeMusicJSON, right: BeMusicJSON): boolean {
  return areFieldsEqual(left, right, {
    ...CHART_COMPARISONS,
    preservation: ({ bms: a }, { bms: b }) =>
      areFieldsEqual(a, b, { sourceLines: areControlFlowEntriesEqual, objectLines: areBMSObjectLinesEqual }),
  });
}

export function areBmsonChartsEquivalent(left: BeMusicJSON, right: BeMusicJSON): boolean {
  return areFieldsEqual(left, right, {
    ...CHART_COMPARISONS,
    preservation: ({ bmson: a }, { bmson: b }) => areFieldsEqual(a, b),
  });
}

function areMeasuresEqual(left: BeMusicMeasure[], right: BeMusicMeasure[]): boolean {
  return areListsEqual(
    [...left].sort((a, b) => a.index - b.index),
    [...right].sort((a, b) => a.index - b.index),
    // The number of the line the length stands on.
    (a, b) => areFieldsEqual(a, b, { bmsLineOrder: notCompared }),
  );
}

const EVENT_COMPARISONS: FieldComparisons<BeMusicEvent> = {
  // `areObjectsEqual` compares these: a position is a fraction, and a channel has several spellings.
  measure: notCompared,
  channel: notCompared,
  position: notCompared,
  value: notCompared,
  // The number of the line the object stands on.
  bmsLineOrder: notCompared,
};

function areEventsEqual(left: BeMusicEvent[], right: BeMusicEvent[]): boolean {
  if (left.length !== right.length) return false;
  return areListsEqual(
    sortEvents(left),
    sortEvents(right),
    (a, b) => areObjectsEqual(a, b) && areFieldsEqual(a, b, EVENT_COMPARISONS),
  );
}

function areBMSExtensionsEqual(left: BeMusicJSON['bms'], right: BeMusicJSON['bms']): boolean {
  return areFieldsEqual(withOptionList(left), withOptionList(right), {
    controlFlow: areControlFlowEntriesEqual,
    exWAVOverridden: (a, b) => areValuesEqual([...(a ?? [])].sort(), [...(b ?? [])].sort()),
    // Taken from the bytes of the file, which the text of a chart does not have.
    wavNameBytePrefixes: notCompared,
  });
}

/** `option` is the last of `options`, or stands for the list in Be-Music JSON written before there was one. */
function withOptionList(bms: BeMusicJSON['bms']): BeMusicJSON['bms'] {
  return { ...bms, option: undefined, options: bms.options ?? (bms.option ? [bms.option] : []) };
}

function areBmsonExtensionsEqual(left: BeMusicJSON['bmson'], right: BeMusicJSON['bmson']): boolean {
  return areFieldsEqual(left, right, {
    barlinesSuppressed: (a, b) => (a === true) === (b === true),
    info: (a, b) => areFieldsEqual(a, b),
    bga: (a, b) => areFieldsEqual(a, b),
  });
}

export function areControlFlowEntriesEqual(left: BMSSourceLineEntry[], right: BMSSourceLineEntry[]): boolean {
  return areListsEqual(left, right, (a, b) =>
    a.kind === 'object' && b.kind === 'object' ? areBMSObjectLineEqual(a, b) : areFieldsEqual(a, b),
  );
}

function areBMSObjectLinesEqual(left: BMSObjectLineEntry[], right: BMSObjectLineEntry[]): boolean {
  return areListsEqual(left, right, areBMSObjectLineEqual);
}

function areBMSObjectLineEqual<Line extends BMSObjectLineEntry & { bmsLineOrder?: number }>(
  left: Line,
  right: Line,
): boolean {
  return areFieldsEqual<BMSObjectLineEntry & { bmsLineOrder?: number }>(left, right, {
    channel: (a, b) => normalizeChannel(a) === normalizeChannel(b),
    events: areEventsEqual,
    // The number of the line.
    bmsLineOrder: notCompared,
  });
}

function areListsEqual<Item>(
  left: readonly Item[],
  right: readonly Item[],
  isEqual: (left: Item, right: Item) => boolean,
): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) if (!isEqual(left[index]!, right[index]!)) return false;
  return true;
}

/** The order of an object's keys is immaterial, and an undefined value is no key, as in JSON text; all else counts. */
function areJSONValuesEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) || Array.isArray(right))
    return Array.isArray(left) && Array.isArray(right) && areListsEqual(left, right, areJSONValuesEqual);
  const a = left as Record<string, unknown>;
  const b = right as Record<string, unknown>;
  const keys = Object.keys(a);
  let count = 0;
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index]!;
    if (a[key] === undefined) continue;
    count += 1;
    if (!Object.hasOwn(b, key) || !areJSONValuesEqual(a[key], b[key])) return false;
  }
  return count === definedKeyCount(b);
}

function definedKeyCount(fields: Record<string, unknown>): number {
  const keys = Object.keys(fields);
  let count = 0;
  for (let index = 0; index < keys.length; index += 1) if (fields[keys[index]!] !== undefined) count += 1;
  return count;
}
