import { cloneJSONFields } from '@be-music/chart-source';
import { replacesMeasureLength, sortEventsInPlace } from '@be-music/chart-model';
import {
  normalizeChannel,
  normalizeObjectKey,
  type BeMusicConditionalTag,
  type BeMusicEvent,
  type BeMusicJSON,
  type BeMusicMeasure,
  type BeMusicPosition,
  type BMSControlFlowObjectEntry,
  type PreparedEvent,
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
 *   `[tokenIndex, tokenCount]`. As in LR2, every two characters take a slot and a character that no ID has reads as
 *   `0`, so a damaged line keeps its other objects in place; a last odd character is dropped.
 *
 * Returns `undefined` when the line contributes nothing (invalid measure length / only rests).
 */
export function buildBMSObjectLineEntry(
  measure: number,
  channel: string,
  data: string,
  base: 36 | 62 = 36,
): BMSControlFlowObjectEntry | undefined {
  if (channel === '02') {
    const measureLength = Number.parseFloat(data);
    if (!Number.isFinite(measureLength) || measureLength <= 0) {
      return undefined;
    }
    return {
      kind: 'object',
      measure,
      channel,
      events: [],
      measureLength,
    };
  }

  const normalize = base === 62 ? normalizeASCIIBase62Code : normalizeASCIIBase36Code;
  const events: Array<Omit<BeMusicEvent, 'position'> & { position: [number, number] }> = [];
  // Every complete slot counts, including rests.
  const slotCount = data.length >> 1;
  for (let slot = 0; slot < slotCount; slot += 1) {
    let high = normalize(data.charCodeAt(slot * 2));
    let low = normalize(data.charCodeAt(slot * 2 + 1));
    if (high < 0) high = 0x30;
    if (low < 0) low = 0x30;
    if (high === 0x30 && low === 0x30) continue;
    events.push({ measure, channel, position: [slot, slotCount], value: String.fromCharCode(high, low) });
  }
  if (events.length === 0) {
    return undefined;
  }
  return {
    kind: 'object',
    measure,
    channel,
    events,
  };
}

export function sortAndNormalizeEvents(
  events: Array<BeMusicEvent | Record<string, unknown>>,
  base: 36 | 62 = 36,
  allowLongKeys = false,
  keepsPrepared = false,
): BeMusicEvent[] {
  const normalized = normalizeEvents(events, base, allowLongKeys, keepsPrepared);
  sortEventsInPlace(normalized);
  return normalized;
}

/**
 * The events of a JSON document in the order it lists them; an event of another shape is left out. What preparing a chart
 * for play worked out for them (`event.prepared`) is dropped, as a file has none, unless `keepsPrepared`: the resolution
 * of a chart passes the events it has tagged.
 */
export function normalizeEvents(
  events: ReadonlyArray<BeMusicEvent | Record<string, unknown>>,
  base: 36 | 62,
  allowLongKeys: boolean,
  keepsPrepared = false,
): BeMusicEvent[] {
  const normalized: BeMusicEvent[] = [];
  for (const event of events) {
    const parsed = normalizeRawEvent(event, base, allowLongKeys);
    if (parsed) {
      if (keepsPrepared && event.prepared !== undefined) parsed.prepared = event.prepared as PreparedEvent;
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
  const { bmsLineOrder: lr2LineOrder } = lineOrderOf(raw.lr2LineOrder);
  if (lr2LineOrder !== undefined) normalized.lr2LineOrder = lr2LineOrder;
  if (bmson) normalized.bmson = bmson;
  if (lrx) normalized.lrx = lrx;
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

/** The `conditional_blocks` branch a bmson object comes from. */
function readConditionalTag(value: unknown): BeMusicConditionalTag | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { block, branch } = value as Record<string, unknown>;
  return isIndex(block) && isIndex(branch) ? { block, branch } : undefined;
}

function isIndex(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function normalizeEventBmsonExtension(value: unknown): BeMusicEvent['bmson'] | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const raw = value as Record<string, unknown>;
  const extension: NonNullable<BeMusicEvent['bmson']> = {};
  const extraFields = cloneJSONFields(raw.extraFields);
  if (extraFields) extension.extraFields = extraFields;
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
  const conditional = readConditionalTag(raw.conditional);
  if (conditional !== undefined) extension.conditional = conditional;
  if (raw.freeZoneSound === true) extension.freeZoneSound = true;
  return Object.keys(extension).length > 0 ? extension : undefined;
}
