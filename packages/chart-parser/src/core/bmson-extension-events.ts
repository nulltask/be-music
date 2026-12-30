import type { BeMusicEvent, BeMusicJSON, BeMusicPosition } from '@be-music/chart-source';
import { createBmsonValueKeyTable, encodeBmsonKey } from './bmson-keys.ts';

/**
 * KaleidBeat's bmson fields for its BMS channels, read as the BMS objects they stand for:
 *
 * - `text_events` → channel `99` with `#TEXTxx`
 * - `judge_rank_events` → channel `A0` with `#EXRANKxx` (the same percentage as `info.judge_rank`, NORMAL = 100)
 * - `speed_events` → channel `SP` with `#SPEEDxx`
 * - `potion_notes` → potions `F` / `G`, the recovery kept exactly on `event.bmson.recovery`
 * - `dummy_notes` → dummy taps `H` / `I`, or with `l > 0` a dummy long note's start and end on `J` / `K`
 * - `dummy_mine_notes` → `L` / `M`; `dummy_potion_notes` → `N` / `O`
 * - `free_zone_channels` → FREE ZONE start and end objects on `SG` (beside the 1P scratch) / `SI` (2P), and the
 *   channel's `name` as a BGM object at each zone's start (marked `freeZoneSound`)
 *
 * The fields stay in the document's unknown fields too, which is how the bmson writer puts them back; none of these
 * channels is one the writer reads.
 */

/** The unknown fields of a document this module reads as objects. */
export const BMSON_OBJECT_FIELDS: readonly string[] = [
  'text_events',
  'judge_rank_events',
  'speed_events',
  'potion_notes',
  'dummy_notes',
  'dummy_mine_notes',
  'dummy_potion_notes',
  'free_zone_channels',
];

type PositionResolver = (y: number) => { measure: number; position: BeMusicPosition };

interface PulseValue<Value> {
  readonly y: number;
  readonly value: Value;
}

interface LaneNote {
  readonly x: number;
  readonly y: number;
  readonly raw: Readonly<Record<string, unknown>>;
}

/** The lane families, by the letter of their 1P channel; the 2P channel is the next letter. */
type LaneFamily = 'F' | 'H' | 'J' | 'L' | 'N';

/** How many distinct values each of the text, judge-rank and speed fields needs a key for, to choose the key base. */
export function countBmsonExtensionValues(document: unknown): number[] {
  const fields = isRecord(document) ? document : {};
  return [
    new Set(readPulseValues(fields.text_events, 'text', readText).map((event) => event.value)).size,
    new Set(readPulseValues(fields.judge_rank_events, 'judge_rank', readPositive).map((event) => event.value)).size,
    new Set(readPulseValues(fields.speed_events, 'rate', readFinite).map((event) => event.value)).size,
  ];
}

/** The lanes the potion, dummy and FREE ZONE fields use, in the shape the bmson lane map numbers lanes from. */
export function listBmsonExtensionLaneNotes(
  document: unknown,
): Array<{ name: string; notes: Array<{ x: number; y: number }> }> {
  const fields = isRecord(document) ? document : {};
  return [
    ...['potion_notes', 'dummy_notes', 'dummy_mine_notes', 'dummy_potion_notes'].map((field) => ({
      name: '',
      notes: readLaneNotes(fields[field]).map(({ x, y }) => ({ x, y })),
    })),
    ...readFreeZoneChannels(fields.free_zone_channels).map((channel) => ({
      name: '',
      notes: channel.notes.map(({ x, y }) => ({ x, y })),
    })),
  ];
}

/** How many WAV slots the FREE ZONE fields need: one for each `free_zone_channels` entry that names a sound. */
export function countBmsonFreeZoneSounds(document: unknown): number {
  const fields = isRecord(document) ? document : {};
  return readFreeZoneChannels(fields.free_zone_channels).filter((channel) => channel.name !== undefined).length;
}

/** Adds the events and definitions the KaleidBeat fields of a bmson document stand for. */
export function pushBmsonExtensionEvents(
  json: BeMusicJSON,
  document: unknown,
  options: {
    keyBase: 36 | 62;
    laneMap: ReadonlyMap<number, string>;
    positionResolver: PositionResolver;
    /** Pulses per beat: a FREE ZONE without `l` is one beat long. */
    resolution: number;
    /** The first WAV slot free for the FREE ZONE sounds (`countBmsonFreeZoneSounds` of them). */
    firstWAVIndex: number;
  },
): void {
  if (!isRecord(document)) return;
  const { keyBase, laneMap, positionResolver, resolution } = options;
  const push = (y: number, channel: string, value: string, bmson?: BeMusicEvent['bmson']): void => {
    const { measure, position } = positionResolver(y);
    json.events.push({ measure, position, channel, value, ...(bmson ? { bmson } : {}) });
  };

  // Of several events on one pulse the last one in the list wins, as for `scroll_events`. Keys follow the ones a
  // previous call (the document's own fields, before a `conditional_blocks` branch's) took.
  const texts = lastPerPulse(readPulseValues(document.text_events, 'text', readText));
  const textKeys = new Map<string, string>();
  const textOffset = Object.keys(json.resources.text).length;
  for (const event of texts) {
    let key = textKeys.get(event.value);
    if (key === undefined) {
      key = encodeBmsonKey(textOffset + textKeys.size + 1, keyBase)!;
      textKeys.set(event.value, key);
      json.resources.text[key] = event.value;
    }
    push(event.y, '99', key);
  }

  const judgeRanks = lastPerPulse(readPulseValues(document.judge_rank_events, 'judge_rank', readPositive));
  const judgeRankKeys = createBmsonValueKeyTable(
    judgeRanks.map((event) => event.value),
    keyBase,
    Object.keys(json.resources.exRank).length,
  );
  for (const [key, value] of Object.entries(judgeRankKeys.table)) json.resources.exRank[key] = String(value);
  judgeRanks.forEach((event, index) => push(event.y, 'A0', judgeRankKeys.keys[index]!));

  const speeds = lastPerPulse(readPulseValues(document.speed_events, 'rate', readFinite));
  const speedKeys = createBmsonValueKeyTable(
    speeds.map((event) => event.value),
    keyBase,
    Object.keys(json.resources.speed).length,
  );
  Object.assign(json.resources.speed, speedKeys.table);
  speeds.forEach((event, index) => push(event.y, 'SP', speedKeys.keys[index]!));

  // A potion's value is its recovery in the key base, as in BMS, so a BMS file written from the chart keeps it; the
  // exact recovery, which may have a fraction, rides on the event.
  const largestValue = keyBase * keyBase - 1;
  for (const note of readLaneNotes(document.potion_notes)) {
    const channel = toExtensionChannel(laneMap.get(note.x), 'F');
    const recovery = readPositive(note.raw.recovery);
    if (channel === undefined || recovery === undefined) continue;
    const value = encodeBmsonKey(Math.min(largestValue, Math.max(1, Math.round(recovery))), keyBase)!;
    push(note.y, channel, value, { recovery });
  }

  // Dummies are never sounded, so their value only has to be one that is not a rest.
  const dummyValue = encodeBmsonKey(1, keyBase)!;
  // `l` (a positive length) makes a dummy long note, and `t` (1-4) its long-note type.
  for (const note of readLaneNotes(document.dummy_notes)) {
    const lane = laneMap.get(note.x);
    const length = readPositive(note.raw.l);
    if (length === undefined) {
      const channel = toExtensionChannel(lane, 'H');
      if (channel !== undefined) push(note.y, channel, dummyValue);
      continue;
    }
    const channel = toExtensionChannel(lane, 'J');
    if (channel === undefined) continue;
    const type = note.raw.t;
    push(note.y, channel, dummyValue, type === 1 || type === 2 || type === 3 || type === 4 ? { t: type } : undefined);
    push(note.y + length, channel, dummyValue);
  }
  for (const [field, family] of [
    ['dummy_mine_notes', 'L'],
    ['dummy_potion_notes', 'N'],
  ] as const) {
    for (const note of readLaneNotes(document[field])) {
      const channel = toExtensionChannel(laneMap.get(note.x), family);
      if (channel !== undefined) push(note.y, channel, dummyValue);
    }
  }

  // A zone is a start and an end object in a row on `SG` / `SI`, so zones that overlap or touch on one side are merged
  // first: paired up as they were, their objects would pair across the zones.
  const zonesByChannel = new Map<string, Array<{ start: number; end: number; soundKey: string | undefined }>>();
  let wavIndex = options.firstWAVIndex;
  for (const freeZone of readFreeZoneChannels(document.free_zone_channels)) {
    let soundKey: string | undefined;
    if (freeZone.name !== undefined) {
      soundKey = encodeBmsonKey(wavIndex, keyBase)!;
      wavIndex += 1;
      json.resources.wav[soundKey] = freeZone.name;
    }
    for (const note of freeZone.notes) {
      const lane = laneMap.get(note.x);
      const channel = lane === '16' ? 'SG' : lane === '26' ? 'SI' : undefined;
      if (channel === undefined) continue;
      const length = readPositive(note.raw.l) ?? resolution;
      let zones = zonesByChannel.get(channel);
      if (zones === undefined) zonesByChannel.set(channel, (zones = []));
      zones.push({ start: note.y, end: note.y + length, soundKey });
    }
  }
  for (const [channel, zones] of zonesByChannel) {
    zones.sort((a, b) => a.start - b.start);
    let merged: { start: number; end: number } | undefined;
    const flush = (): void => {
      if (merged === undefined) return;
      push(merged.start, channel, dummyValue);
      push(merged.end, channel, dummyValue);
    };
    for (const zone of zones) {
      if (zone.soundKey !== undefined) push(zone.start, '01', zone.soundKey, { freeZoneSound: true });
      if (merged !== undefined && zone.start <= merged.end) {
        merged.end = Math.max(merged.end, zone.end);
        continue;
      }
      flush();
      merged = { start: zone.start, end: zone.end };
    }
    flush();
  }
}

/**
 * The extension channel of a family on a playable lane: the 1P letter for `1x`, the next letter for `2x`. The lane
 * families take the classic `1`-`9` lane digits only.
 */
function toExtensionChannel(playableChannel: string | undefined, family: LaneFamily): string | undefined {
  if (playableChannel === undefined || playableChannel.length !== 2) return undefined;
  const side = playableChannel[0];
  const digit = playableChannel.charCodeAt(1);
  if ((side !== '1' && side !== '2') || digit < 0x31 || digit > 0x39) return undefined;
  const letter = side === '1' ? family : String.fromCharCode(family.charCodeAt(0) + 1);
  return `${letter}${playableChannel[1]}`;
}

function readPulseValues<Value>(
  input: unknown,
  field: string,
  read: (raw: unknown) => Value | undefined,
): Array<PulseValue<Value>> {
  if (!Array.isArray(input)) return [];
  const events: Array<PulseValue<Value>> = [];
  for (const raw of input) {
    if (!isRecord(raw) || !isFiniteNumber(raw.y) || raw.y < 0) continue;
    const value = read(raw[field]);
    if (value !== undefined) events.push({ y: raw.y, value });
  }
  return events;
}

function lastPerPulse<Value>(events: ReadonlyArray<PulseValue<Value>>): Array<PulseValue<Value>> {
  const byPulse = new Map<number, PulseValue<Value>>();
  for (const event of events) {
    byPulse.delete(event.y);
    byPulse.set(event.y, event);
  }
  return [...byPulse.values()];
}

/** Notes with a lane `x` (1 or more) and a pulse `y`, each with the entry it was read from. */
function readFreeZoneChannels(input: unknown): Array<{ name: string | undefined; notes: LaneNote[] }> {
  if (!Array.isArray(input)) return [];
  return input.filter(isRecord).map((channel) => ({
    name: typeof channel.name === 'string' && channel.name !== '' ? channel.name : undefined,
    notes: readLaneNotes(channel.notes),
  }));
}

function readLaneNotes(input: unknown): LaneNote[] {
  if (!Array.isArray(input)) return [];
  const notes: LaneNote[] = [];
  for (const raw of input) {
    if (!isRecord(raw) || !isFiniteNumber(raw.x) || !isFiniteNumber(raw.y) || raw.y < 0) continue;
    const x = Math.floor(raw.x);
    if (x >= 1) notes.push({ x, y: raw.y, raw });
  }
  return notes;
}

function readText(raw: unknown): string | undefined {
  return typeof raw === 'string' ? raw : undefined;
}

function readPositive(raw: unknown): number | undefined {
  return isFiniteNumber(raw) && raw > 0 ? raw : undefined;
}

function readFinite(raw: unknown): number | undefined {
  return isFiniteNumber(raw) ? raw : undefined;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
