import { cloneJSONFields } from '@be-music/chart-source';
import { replacesMeasureLength, sortEventsInPlace } from '@be-music/chart-model';
import {
  normalizeChannel,
  normalizeObjectKey,
  type BeMusicEvent,
  type BeMusicJSON,
  type BeMusicMeasure,
  type BeMusicPosition,
  type BMSObjectLineEntry,
} from '@be-music/chart-source';
import {
  normalizeASCIIBase36Code,
  normalizeASCIIBase62Code,
  normalizeFractionNumerator,
  normalizeNonNegativeInt,
  normalizePositiveInt,
} from '@be-music/shared-utils/core';

import { normalizeLRXEventExtensions } from './lrx-extensions.ts';

export function normalizeBmsonNoteLength(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return Math.floor(value);
}

/**
 * Builds the canonical entry for one BMS object data line (`#mmmcc:data`).
 *
 * Single implementation of the line → entry rule shared by the strict parse path and the control-flow capture path
 * (`#RANDOM` / `#IF` / `#SWITCH` bodies), so both interpret a line identically:
 *
 * - Channel `02` carries a measure-length factor — parsed as float, non-positive / non-finite values are dropped.
 * - Every other channel is a token stream — `00` is a rest, non-zero 2-char tokens become events positioned as
 *   `[tokenIndex, tokenCount]`.
 *
 * Returns `undefined` when the line contributes nothing (invalid measure length / only rests).
 */
export function buildBMSObjectLineEntry(
  measure: number,
  channel: string,
  data: string,
  base: 36 | 62 = 36,
): BMSObjectLineEntry | undefined {
  if (channel === '02') {
    const measureLength = Number.parseFloat(data);
    if (!Number.isFinite(measureLength) || measureLength <= 0) {
      return undefined;
    }
    return {
      measure,
      channel,
      events: [],
      measureLength,
    };
  }

  const normalize = base === 62 ? normalizeASCIIBase62Code : normalizeASCIIBase36Code;
  const events: Array<Omit<BeMusicEvent, 'position'> & { position: [number, number] }> = [];
  let tokenCount = 0;
  let highCode = -1;
  for (let index = 0; index < data.length; index += 1) {
    const code = data.charCodeAt(index);
    // BMS reads one contiguous run of slots. Text after whitespace takes no space in the measure.
    if (code === 0x20 || code === 0x09 || code === 0x0b || code === 0x0c) break;
    const normalizedCode = normalize(code);
    if (normalizedCode < 0) continue;
    if (highCode < 0) {
      highCode = normalizedCode;
      continue;
    }
    if (highCode !== 0x30 || normalizedCode !== 0x30) {
      events.push({
        measure,
        channel,
        position: [tokenCount, 0],
        value: String.fromCharCode(highCode, normalizedCode),
      });
    }
    tokenCount += 1;
    highCode = -1;
  }
  // The denominator counts every complete slot, including rests.
  for (const event of events) event.position[1] = tokenCount;
  if (events.length === 0) {
    return undefined;
  }
  return {
    measure,
    channel,
    events,
  };
}

export function sortAndNormalizeEvents(
  events: Array<BeMusicEvent | Record<string, unknown>>,
  base: 36 | 62 = 36,
  allowLongKeys = false,
): BeMusicEvent[] {
  const normalized = normalizeEvents(events, base, allowLongKeys);
  sortEventsInPlace(normalized);
  return normalized;
}

/** The events of a JSON document in the order it lists them; an event of another shape is left out. */
export function normalizeEvents(
  events: ReadonlyArray<BeMusicEvent | Record<string, unknown>>,
  base: 36 | 62,
  allowLongKeys: boolean,
): BeMusicEvent[] {
  const normalized: BeMusicEvent[] = [];
  for (const event of events) {
    const parsed = normalizeRawEvent(event, base, allowLongKeys);
    if (parsed) {
      normalized.push(parsed);
    }
  }
  return normalized;
}

/** Sets the length of a measure, unless a later line of the file has set it (`bmsLineOrder`). */
export function upsertMeasureLength(
  json: BeMusicJSON,
  next: BeMusicMeasure,
  measureByIndex: Map<number, BeMusicMeasure>,
): void {
  const current = measureByIndex.get(next.index);
  if (current === undefined) {
    json.measures.push(next);
    measureByIndex.set(next.index, next);
  } else if (replacesMeasureLength(next, current)) {
    current.length = next.length;
    if (next.bmsLineOrder !== undefined) current.bmsLineOrder = next.bmsLineOrder;
  }
}

/** `{ bmsLineOrder }` where `value` is the order of a line, to spread into what the line made. */
export function lineOrderOf(value: unknown): { bmsLineOrder?: number } {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? { bmsLineOrder: value } : {};
}

function normalizeRawEvent(
  event: BeMusicEvent | Record<string, unknown>,
  base: 36 | 62 = 36,
  allowLongKeys = false,
): BeMusicEvent | undefined {
  const raw = event as Record<string, unknown>;
  const measure = normalizeMeasure(raw.measure);
  const channel = normalizeEventChannel(raw.channel);
  const value = normalizeEventValue(raw.value, base, allowLongKeys);
  const position = normalizePosition(raw.position);
  if (measure === undefined || channel === undefined || value === undefined || position === undefined) {
    return undefined;
  }
  const bmson = normalizeEventBmsonExtension(raw.bmson);
  const lrx = normalizeLRXEventExtensions(raw.lrx);
  // Optional fields are assigned rather than spread, so every event shares the hidden classes the parsers' plain event
  // literals start from; spreads give each call site its own, and the extra shapes slow every event comparison.
  const normalized: BeMusicEvent = { measure, channel, position, value };
  const { bmsLineOrder } = lineOrderOf(raw.bmsLineOrder);
  if (bmsLineOrder !== undefined) normalized.bmsLineOrder = bmsLineOrder;
  if (bmson) normalized.bmson = bmson;
  if (lrx) normalized.lrx = lrx;
  const conditional = raw.conditional as Record<string, unknown> | undefined;
  if (
    typeof conditional === 'object' &&
    conditional !== null &&
    Number.isSafeInteger(conditional.block) &&
    Number.isSafeInteger(conditional.branch) &&
    (conditional.block as number) >= 0 &&
    (conditional.branch as number) >= 0
  ) {
    normalized.conditional = { block: conditional.block as number, branch: conditional.branch as number };
  }
  return normalized;
}

function normalizeMeasure(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return undefined;
  }
  return normalizeNonNegativeInt(value);
}

function normalizeEventChannel(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  return normalizeChannel(value);
}

function normalizeEventValue(value: unknown, base: 36 | 62 = 36, allowLongKeys = false): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  return normalizeObjectKey(value, base, allowLongKeys);
}

function normalizePosition(position: unknown): BeMusicPosition | undefined {
  if (!Array.isArray(position) || position.length < 2) {
    return undefined;
  }
  const denominator = normalizePositionDenominator(position[1]);
  if (denominator === undefined) {
    return undefined;
  }
  const numerator = normalizePositionNumerator(position[0], denominator);
  if (numerator === undefined) {
    return undefined;
  }
  return [numerator, denominator];
}

function normalizePositionDenominator(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return undefined;
  }
  return normalizePositiveInt(value);
}

function normalizePositionNumerator(value: unknown, denominator: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return undefined;
  }
  return normalizeFractionNumerator(value, denominator);
}

function normalizeEventBmsonExtension(value: unknown): BeMusicEvent['bmson'] | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const raw = value as Record<string, unknown>;
  const extension: NonNullable<BeMusicEvent['bmson']> = {};
  const extraFields = cloneJSONFields(raw.extraFields);
  if (extraFields) extension.extraFields = extraFields;
  for (const key of ['sampleOffsetSeconds', 'sampleDurationSeconds'] as const) {
    const seconds = raw[key];
    if (typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0) extension[key] = seconds;
  }
  const length = normalizeBmsonNoteLength(raw.l);
  if (length !== undefined) {
    extension.l = length;
  }
  if (typeof raw.up === 'boolean') extension.up = raw.up;
  if (typeof raw.c === 'boolean') {
    extension.c = raw.c;
  }
  // beatoraja bmson extension — per-note long-note type (1: LN, 2: CN, 3: HCN; KaleidBeat adds 4: HLN).
  if (raw.t === 1 || raw.t === 2 || raw.t === 3 || raw.t === 4) {
    extension.t = raw.t;
  }
  // Per-mine gauge damage — sourced from bmson `mine_channels[].notes[].damage`. 0 is a valid value (the chart authored
  // a no-damage decoration mine), so the guard checks `Number.isFinite` rather than truthiness.
  if (typeof raw.damage === 'number' && Number.isFinite(raw.damage) && raw.damage >= 0) {
    extension.damage = raw.damage;
  }
  // KaleidBeat's potion recovery, from bmson `potion_notes[].recovery`.
  if (typeof raw.recovery === 'number' && Number.isFinite(raw.recovery) && raw.recovery > 0) {
    extension.recovery = raw.recovery;
  }
  // The `conditional_blocks` branch of a `default` branch's object.
  const conditional = raw.conditional as { block?: unknown; branch?: unknown } | undefined;
  if (conditional !== undefined && typeof conditional.block === 'number' && typeof conditional.branch === 'number') {
    extension.conditional = { block: conditional.block, branch: conditional.branch };
  }
  if (raw.freeZoneSound === true) extension.freeZoneSound = true;
  return Object.keys(extension).length > 0 ? extension : undefined;
}
