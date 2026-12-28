import {
  normalizeChannel,
  normalizeObjectKey,
  resolveBMSBase,
  type BeMusicEvent,
  type BeMusicJSON,
} from '@be-music/chart-source';
import {
  createBeatResolver,
  normalizePositionDenominator,
  normalizePositionNumerator,
  sortEvents,
  type BeatResolver,
} from './beats.ts';
import { isPlayableNormalizedChannel, mapBMSLongNoteNormalizedChannelToPlayable } from './channels.ts';
import { pairLaneObjects, type LaneSpot, type LaneRole, type LanePairs } from './lane-pairs.ts';

export interface BMSLongNote {
  event: BeMusicEvent;
  sourceChannel: string;
  channel: string;
  beat: number;
  endBeat?: number;
  /**
   * The object the tail is read from: the closing object of an `#LNTYPE 1` pair, or the last object of an `#LNTYPE 2`
   * run, whose tail is one cell after it. Set together with {@link endBeat}.
   */
  endEvent?: BeMusicEvent;
}

export interface BMSLongNoteResolution {
  notes: BMSLongNote[];
  suppressedTriggerEvents: Set<BeMusicEvent>;
  /** The `#LNTYPE` the `5x` / `6x` objects were read with: the chart's own, else inferred or 1. */
  lnType: 1 | 2;
}

export interface ResolveBMSLongNotesOptions {
  inferLNTypeWhenMissing?: boolean;
}

interface ResolvedBMSLongNoteEvent {
  event: BeMusicEvent;
  sourceChannel: string;
  channel: string;
}

export function resolveBMSLongNotes(
  json: BeMusicJSON,
  options: ResolveBMSLongNotesOptions = {},
): BMSLongNoteResolution {
  const declaredLNType = json.bms.lnType === 1 || json.bms.lnType === 2 ? json.bms.lnType : 1;
  if (json.sourceFormat !== 'bms') {
    return {
      notes: [],
      suppressedTriggerEvents: new Set(),
      lnType: declaredLNType,
    };
  }

  const longNoteEvents = prepareResolvedBMSLongNoteEvents(json.events);
  if (longNoteEvents.length === 0) {
    return {
      notes: [],
      suppressedTriggerEvents: new Set(),
      lnType: declaredLNType,
    };
  }

  const beatResolver = createBeatResolver(json);
  const lnType = resolveBMSLongNoteType(json, () => longNoteEvents, options);
  if (lnType === 2) return { ...resolveBMSLongNotesType2(longNoteEvents, beatResolver), lnType };
  return { ...resolveBMSLongNotesType1(json, longNoteEvents, beatResolver), lnType };
}

/** An object of a `1x` / `2x` lane, those of its `5x` / `6x` channel included. */
interface ChartLaneSpot extends LaneSpot {
  readonly event: BeMusicEvent;
}

/** The {@link pairLaneObjects} of each lane `events` (sorted) are on. */
function pairLanes(
  events: readonly BeMusicEvent[],
  ends: LongNoteEndObjects,
  idBase: 36 | 62,
  beatResolver: BeatResolver,
  inTurn: boolean,
): Array<LanePairs<ChartLaneSpot>> {
  const lanes = new Map<string, ChartLaneSpot[]>();
  for (const event of events) {
    const channel = normalizeChannel(event.channel);
    const longNoteLane = mapBMSLongNoteNormalizedChannelToPlayable(channel);
    if (longNoteLane === undefined && !isPlayableNormalizedChannel(channel)) continue;
    const object: ChartLaneSpot = {
      event,
      at: beatResolver.eventToBeat(event),
      role: longNoteLane !== undefined ? 'in-turn' : readOrdinaryRole(event.value, ends, idBase),
      order: event.bmsLineOrder,
    };
    const lane = longNoteLane ?? channel;
    const objects = lanes.get(lane);
    if (objects === undefined) lanes.set(lane, [object]);
    else objects.push(object);
  }
  const paired: Array<LanePairs<ChartLaneSpot>> = [];
  for (const objects of lanes.values()) paired.push(pairLaneObjects(objects, { inTurn }));
  return paired;
}

/** Reads what each object of a lane of `json` does to its long notes, for {@link pairLaneObjects}. */
export function createLaneRoleReader(json: BeMusicJSON): (event: BeMusicEvent) => LaneRole {
  const idBase = resolveBMSBase(json);
  const ends = collectLongNoteEndObjects(json, idBase);
  return ({ channel, value }) =>
    mapBMSLongNoteNormalizedChannelToPlayable(normalizeChannel(channel)) !== undefined
      ? 'in-turn'
      : readOrdinaryRole(value, ends, idBase);
}

/** What an object of a `1x` / `2x` channel does to the long notes of its lane. */
function readOrdinaryRole(value: string, ends: LongNoteEndObjects, idBase: 36 | 62): LaneRole {
  if (ends.size === 0) return 'note';
  const key = normalizeObjectKey(value, idBase);
  if (!ends.has(key)) return 'note';
  return ends.get(key) === undefined ? 'lnobj' : 'end';
}

export function collectLNOBJEndEvents(json: BeMusicJSON, options: ResolveBMSLongNotesOptions = {}): Set<BeMusicEvent> {
  return resolveLNOBJLongNotes(json, options).endEvents;
}

export interface LNOBJLongNoteResolution {
  startToEndBeat: Map<BeMusicEvent, number>;
  /** The end object each long-note start pairs with (the same pairs as {@link startToEndBeat}). */
  startToEndEvent: Map<BeMusicEvent, BeMusicEvent>;
  /**
   * The objects that end a long note: those of {@link startToEndEvent}, and the `#LNOBJ` objects that end a `5x` / `6x`
   * note, whose pairs are in {@link resolveBMSLongNotes}.
   */
  endEvents: Set<BeMusicEvent>;
  /**
   * The long-note mode of the starts whose end object is a KaleidBeat `#CNOBJ` (2), `#HCNOBJ` (3) or `#HLNOBJ` (4).
   * A start paired by `#LNOBJ` has no entry and follows the chart's mode.
   */
  startToMode: Map<BeMusicEvent, 2 | 3 | 4>;
  /**
   * The ordinary object stacked on a `#CNOBJ` / `#HCNOBJ` / `#HLNOBJ` end object (same lane and position, written on
   * another line), by long-note start: KaleidBeat plays it when the note is released.
   */
  startToEndSoundEvent: Map<BeMusicEvent, BeMusicEvent>;
  /** Every object in {@link startToEndSoundEvent}: not a note of its own. */
  endSoundEvents: Set<BeMusicEvent>;
}

function emptyLNOBJResolution(): LNOBJLongNoteResolution {
  return {
    startToEndBeat: new Map(),
    startToEndEvent: new Map(),
    endEvents: new Set(),
    startToMode: new Map(),
    startToEndSoundEvent: new Map(),
    endSoundEvents: new Set(),
  };
}

/** The ids of a chart's end objects, see {@link collectLongNoteEndObjects}. */
type LongNoteEndObjects = ReadonlyMap<string, 2 | 3 | 4 | undefined>;

/**
 * The end-object ids of a chart with the mode each one forces: the last `#LNOBJ` (no mode of its own) and the last
 * KaleidBeat `#CNOBJ`, `#HCNOBJ` and `#HLNOBJ`. Each header names one id, a later line replacing an earlier one. An id
 * named by several headers is the `#HLNOBJ` first, then the `#HCNOBJ`, the `#CNOBJ` and the `#LNOBJ`.
 */
function collectLongNoteEndObjects(json: BeMusicJSON, idBase: 36 | 62): LongNoteEndObjects {
  const ends = new Map<string, 2 | 3 | 4 | undefined>();
  const add = (values: readonly string[] | undefined, mode: 2 | 3 | 4 | undefined): void => {
    let last: string | undefined;
    for (const value of values ?? []) {
      if (typeof value === 'string' && value.length > 0) last = value;
    }
    if (last !== undefined) ends.set(normalizeObjectKey(last, idBase), mode);
  };
  add(json.bms.lnObjs, undefined);
  add(json.bms.cnObjs, 2);
  add(json.bms.hcnObjs, 3);
  add(json.bms.hlnObjs, 4);
  return ends;
}

/** The long notes that end on an end object. `options` is how the chart's `5x` / `6x` objects are read beside them. */
export function resolveLNOBJLongNotes(
  json: BeMusicJSON,
  options: ResolveBMSLongNotesOptions = {},
): LNOBJLongNoteResolution {
  if (json.sourceFormat !== 'bms') {
    return emptyLNOBJResolution();
  }

  const idBase = resolveBMSBase(json);
  const endObjects = collectLongNoteEndObjects(json, idBase);
  if (endObjects.size === 0) {
    return emptyLNOBJResolution();
  }

  const resolution = emptyLNOBJResolution();
  const { startToEndBeat, startToEndEvent, endEvents, startToMode, startToEndSoundEvent, endSoundEvents } = resolution;
  const inTurn = resolveBMSLongNoteType(json, () => prepareResolvedBMSLongNoteEvents(json.events), options) === 1;
  const events = sortEvents(json.events);
  for (const { pairs, endSounds } of pairLanes(events, endObjects, idBase, createBeatResolver(json), inTurn)) {
    for (const { start, end } of pairs) {
      if (end.role === 'in-turn') continue;
      endEvents.add(end.event);
      if (start.role === 'in-turn') continue;
      startToEndBeat.set(start.event, end.at);
      startToEndEvent.set(start.event, end.event);
      const mode = endObjects.get(normalizeObjectKey(end.event.value, idBase));
      if (mode !== undefined) startToMode.set(start.event, mode);
      const endSound = endSounds.get(end)?.event;
      if (endSound === undefined) continue;
      startToEndSoundEvent.set(start.event, endSound);
      endSoundEvents.add(endSound);
    }
  }
  return resolution;
}

/** `#LNTYPE 1`: the notes of the `5x` / `6x` objects, as {@link pairLaneObjects} pairs them. */
function resolveBMSLongNotesType1(
  json: BeMusicJSON,
  events: readonly ResolvedBMSLongNoteEvent[],
  beatResolver: BeatResolver,
): Omit<BMSLongNoteResolution, 'lnType'> {
  // The `1x` / `2x` objects of the lanes take part in a chart with an `#LNOBJ` alone.
  const idBase = resolveBMSBase(json);
  const endObjects = collectLongNoteEndObjects(json, idBase);
  const hasLNOBJ = [...endObjects.values()].includes(undefined);
  const laneEvents = hasLNOBJ ? sortEvents(json.events) : events.map(({ event }) => event);
  const ends = new Map<BeMusicEvent, ChartLaneSpot>();
  const suppressedTriggerEvents = new Set<BeMusicEvent>();
  for (const { pairs } of pairLanes(laneEvents, endObjects, idBase, beatResolver, true)) {
    for (const { start, end } of pairs) {
      if (start.role !== 'in-turn') continue;
      ends.set(start.event, end);
      suppressedTriggerEvents.add(end.event);
    }
  }
  const notes: BMSLongNote[] = [];
  for (const { event, sourceChannel, channel } of events) {
    if (suppressedTriggerEvents.has(event)) continue;
    const beat = beatResolver.eventToBeat(event);
    const end = ends.get(event);
    const note: BMSLongNote = { event, sourceChannel, channel, beat };
    if (end !== undefined && end.at > beat) {
      note.endBeat = end.at;
      note.endEvent = end.event;
    }
    notes.push(note);
  }
  return { notes, suppressedTriggerEvents };
}

function prepareResolvedBMSLongNoteEvents(events: ReadonlyArray<BeMusicEvent>): ResolvedBMSLongNoteEvent[] {
  const prepared: ResolvedBMSLongNoteEvent[] = [];
  // Only the `5x` / `6x` objects are sorted, not the whole chart: the sort is stable, so they come out in the same order
  // as when picked from the sorted chart.
  const longNoteEvents = events.filter(
    (event) => mapBMSLongNoteNormalizedChannelToPlayable(normalizeChannel(event.channel)) !== undefined,
  );
  for (const event of sortEvents(longNoteEvents)) {
    const sourceChannel = normalizeChannel(event.channel);
    const mapped = mapBMSLongNoteNormalizedChannelToPlayable(sourceChannel)!;
    prepared.push({
      event,
      sourceChannel,
      channel: mapped,
    });
  }
  return prepared;
}

function resolveBMSLongNotesType2(
  events: ResolvedBMSLongNoteEvent[],
  beatResolver: BeatResolver,
): Omit<BMSLongNoteResolution, 'lnType'> {
  const notes: BMSLongNote[] = [];
  const suppressedTriggerEvents = new Set<BeMusicEvent>();
  const eventsByChannel = groupResolvedLongNoteEventsBySourceChannel(events);

  for (const channelEvents of eventsByChannel.values()) {
    let runNote: BMSLongNote | undefined;
    let previousEvent: BeMusicEvent | undefined;

    for (const item of channelEvents) {
      const beat = beatResolver.eventToBeat(item.event);
      if (!runNote) {
        runNote = {
          event: item.event,
          sourceChannel: item.sourceChannel,
          channel: item.channel,
          beat,
        };
        notes.push(runNote);
        previousEvent = item.event;
        continue;
      }

      if (previousEvent && isBMSLongNoteType2Continuation(previousEvent, item.event)) {
        suppressedTriggerEvents.add(item.event);
        previousEvent = item.event;
        continue;
      }

      if (previousEvent) {
        const endBeat = resolveBMSLongNoteType2SegmentEndBeat(previousEvent, beatResolver);
        if (endBeat > runNote.beat) {
          runNote.endBeat = endBeat;
          runNote.endEvent = previousEvent;
        }
      }
      runNote = {
        event: item.event,
        sourceChannel: item.sourceChannel,
        channel: item.channel,
        beat,
      };
      notes.push(runNote);
      previousEvent = item.event;
    }

    if (runNote && previousEvent) {
      const endBeat = resolveBMSLongNoteType2SegmentEndBeat(previousEvent, beatResolver);
      if (endBeat > runNote.beat) {
        runNote.endBeat = endBeat;
        runNote.endEvent = previousEvent;
      }
    }
  }

  notes.sort((left, right) => {
    if (left.beat !== right.beat) {
      return left.beat - right.beat;
    }
    if (left.channel !== right.channel) {
      return left.channel < right.channel ? -1 : 1;
    }
    if (left.event.value !== right.event.value) {
      return left.event.value < right.event.value ? -1 : 1;
    }
    return 0;
  });

  return { notes, suppressedTriggerEvents };
}

/** `listEvents` lists the chart's `5x` / `6x` objects, which only an inferred `#LNTYPE` is read from. */
function resolveBMSLongNoteType(
  json: BeMusicJSON,
  listEvents: () => ResolvedBMSLongNoteEvent[],
  options: ResolveBMSLongNotesOptions,
): 1 | 2 {
  if (json.bms.lnType === 1 || json.bms.lnType === 2) {
    return json.bms.lnType;
  }
  if (options.inferLNTypeWhenMissing !== true) {
    return 1;
  }
  return inferBMSLongNoteType(listEvents(), resolveBMSBase(json));
}

function inferBMSLongNoteType(events: ResolvedBMSLongNoteEvent[], idBase: 36 | 62): 1 | 2 {
  for (const channelEvents of groupResolvedLongNoteEventsBySourceChannel(events).values()) {
    let previous: BeMusicEvent | undefined;
    let previousValue: string | undefined;
    let continuationCount = 0;
    for (const item of channelEvents) {
      const value = normalizeObjectKey(item.event.value, idBase);
      if (previous && previousValue === value && isBMSLongNoteType2Continuation(previous, item.event)) {
        // A single same-value continuation is ambiguous because legacy LNTYPE=1 charts also use same-value pairs for
        // their start/end markers.
        continuationCount += 1;
        if (continuationCount >= 2) {
          return 2;
        }
      } else {
        continuationCount = 0;
      }
      previous = item.event;
      previousValue = value;
    }
  }

  return 1;
}

function groupResolvedLongNoteEventsBySourceChannel(
  events: ReadonlyArray<ResolvedBMSLongNoteEvent>,
): Map<string, ResolvedBMSLongNoteEvent[]> {
  const grouped = new Map<string, ResolvedBMSLongNoteEvent[]>();
  for (const item of events) {
    const bucket = grouped.get(item.sourceChannel);
    if (bucket) {
      bucket.push(item);
      continue;
    }
    grouped.set(item.sourceChannel, [item]);
  }
  return grouped;
}

function isBMSLongNoteType2Continuation(previous: BeMusicEvent, current: BeMusicEvent): boolean {
  if (current.measure === previous.measure) {
    return (
      current.position[1] === previous.position[1] &&
      normalizePositionNumerator(current.position[0], normalizePositionDenominator(current.position[1])) ===
        normalizePositionNumerator(previous.position[0], normalizePositionDenominator(previous.position[1])) + 1
    );
  }

  if (current.measure !== previous.measure + 1) {
    return false;
  }

  const previousDenominator = normalizePositionDenominator(previous.position[1]);
  const previousNumerator = normalizePositionNumerator(previous.position[0], previousDenominator);
  const currentDenominator = normalizePositionDenominator(current.position[1]);
  const currentNumerator = normalizePositionNumerator(current.position[0], currentDenominator);

  return previousNumerator + 1 === previousDenominator && currentNumerator === 0;
}

function resolveBMSLongNoteType2SegmentEndBeat(event: BeMusicEvent, beatResolver: BeatResolver): number {
  const measure = Math.max(0, Math.floor(event.measure));
  const denominator = normalizePositionDenominator(event.position[1]);
  const numerator = normalizePositionNumerator(event.position[0], denominator);
  const nextNumerator = numerator + 1;
  if (nextNumerator >= denominator) {
    return beatResolver.measureToBeat(measure + 1, 0);
  }
  return beatResolver.measureToBeat(measure, nextNumerator / denominator);
}
