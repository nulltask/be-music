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
  normalizedValue: string;
}

const NONE: ReadonlySet<BeMusicEvent> = new Set();

interface NormalizedChartEvent {
  event: BeMusicEvent;
  normalizedChannel: string;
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

  const longNoteEvents = prepareResolvedBMSLongNoteEvents(json.events, resolveBMSBase(json));
  if (longNoteEvents.length === 0) {
    return {
      notes: [],
      suppressedTriggerEvents: new Set(),
      lnType: declaredLNType,
    };
  }

  const beatResolver = createBeatResolver(json);
  const lnType = resolveBMSLongNoteType(json, longNoteEvents, options);
  if (lnType === 2) return { ...resolveBMSLongNotesType2(longNoteEvents, beatResolver), lnType };
  return {
    ...resolveBMSLongNotesType1(longNoteEvents, collectLNOBJLaneObjects(json, beatResolver), beatResolver),
    lnType,
  };
}

/** An object of a `1x` / `2x` lane, and whether it is the chart's `#LNOBJ` object. */
interface LNOBJLaneObject {
  event: BeMusicEvent;
  beat: number;
  ends: boolean;
}

/**
 * The `1x` / `2x` objects of each lane in play order, for the `5x` / `6x` notes an `#LNOBJ` object ends. Empty without an
 * `#LNOBJ`. KaleidBeat's `#CNOBJ`, `#HCNOBJ` and `#HLNOBJ` end no such note: LR2 and beatoraja do not know them.
 */
function collectLNOBJLaneObjects(json: BeMusicJSON, beatResolver: BeatResolver): Map<string, LNOBJLaneObject[]> {
  const lanes = new Map<string, LNOBJLaneObject[]>();
  const idBase = resolveBMSBase(json);
  const endObjects = collectLongNoteEndObjects(json, idBase);
  if (![...endObjects.values()].includes(undefined)) return lanes;
  const prepared = prepareNormalizedChartEvents(json.events);
  const overwritten = collectOverwrittenBMSObjects(prepared, beatResolver);
  for (const { event, normalizedChannel } of prepared) {
    if (!isPlayableNormalizedChannel(normalizedChannel) || overwritten.has(event)) continue;
    const value = normalizeObjectKey(event.value, idBase);
    const ends = endObjects.has(value) && endObjects.get(value) === undefined;
    const object = { event, beat: beatResolver.eventToBeat(event), ends };
    const lane = lanes.get(normalizedChannel);
    if (lane === undefined) lanes.set(normalizedChannel, [object]);
    else lane.push(object);
  }
  return lanes;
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

/**
 * The end-object ids of a chart with the mode each one forces: the last `#LNOBJ` (no mode of its own) and the last
 * KaleidBeat `#CNOBJ`, `#HCNOBJ` and `#HLNOBJ`. Each header names one id, a later line replacing an earlier one. An id
 * named by several headers is the `#HLNOBJ` first, then the `#HCNOBJ`, the `#CNOBJ` and the `#LNOBJ`.
 */
function collectLongNoteEndObjects(json: BeMusicJSON, idBase: 36 | 62): Map<string, 2 | 3 | 4 | undefined> {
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

  const beatResolver = createBeatResolver(json);
  const preparedEvents = prepareNormalizedChartEvents(json.events);
  const legacyLongNotePositions = collectLegacyLongNotePositions(preparedEvents, beatResolver);
  const pendingStartByChannel = new Map<string, { event: BeMusicEvent; beat: number }>();
  const startToEndBeat = new Map<BeMusicEvent, number>();
  const startToEndEvent = new Map<BeMusicEvent, BeMusicEvent>();
  const endEvents = new Set<BeMusicEvent>();

  const startToMode = new Map<BeMusicEvent, 2 | 3 | 4>();
  const startToEndSoundEvent = new Map<BeMusicEvent, BeMusicEvent>();
  const endSoundEvents = new Set<BeMusicEvent>();

  const overwritten = collectOverwrittenBMSObjects(preparedEvents, beatResolver);
  const stackedEndSounds = collectStackedEndSounds(preparedEvents, beatResolver, endObjects, idBase, overwritten);
  const closesLegacyNote =
    legacyLongNotePositions.size > 0 ? resolveBMSLongNotes(json, options).suppressedTriggerEvents : NONE;
  for (const item of preparedEvents) {
    const { event, normalizedChannel } = item;
    if (!isPlayableNormalizedChannel(normalizedChannel) || overwritten.has(event)) {
      continue;
    }
    const beat = beatResolver.eventToBeat(event);
    if (legacyLongNotePositions.has(`${normalizedChannel}:${beat}`)) {
      pendingStartByChannel.delete(normalizedChannel);
      continue;
    }

    if (closesLegacyNote.has(event)) {
      endEvents.add(event);
      pendingStartByChannel.delete(normalizedChannel);
      continue;
    }

    const normalizedValue = normalizeObjectKey(event.value, idBase);
    if (endObjects.has(normalizedValue)) {
      const start = pendingStartByChannel.get(normalizedChannel);
      if (start && beat > start.beat) {
        startToEndBeat.set(start.event, beat);
        startToEndEvent.set(start.event, event);
        endEvents.add(event);
        const mode = endObjects.get(normalizedValue);
        if (mode !== undefined) startToMode.set(start.event, mode);
        const endSound = stackedEndSounds.get(event);
        if (endSound !== undefined) {
          startToEndSoundEvent.set(start.event, endSound);
          endSoundEvents.add(endSound);
        }
      }
      pendingStartByChannel.delete(normalizedChannel);
      continue;
    }

    pendingStartByChannel.set(normalizedChannel, { event, beat });
  }

  return {
    startToEndBeat,
    startToEndEvent,
    endEvents,
    startToMode,
    startToEndSoundEvent,
    endSoundEvents,
  };
}

/**
 * KaleidBeat end sounds: where a `#CNOBJ` / `#HCNOBJ` / `#HLNOBJ` end object and an ordinary object share a lane and
 * position, the end object stays the note's end whatever the line order, and the ordinary object is its end sound.
 * The loser of the pair is added to `overwritten`, so it neither starts nor ends a note; `#LNOBJ` ends keep the plain
 * line-order rule.
 */
function collectStackedEndSounds(
  events: readonly NormalizedChartEvent[],
  beatResolver: BeatResolver,
  endObjects: ReadonlyMap<string, 2 | 3 | 4 | undefined>,
  idBase: 36 | 62,
  overwritten: Set<BeMusicEvent>,
): Map<BeMusicEvent, BeMusicEvent> {
  const sounds = new Map<BeMusicEvent, BeMusicEvent>();
  let hasModeEnd = false;
  for (const mode of endObjects.values()) hasModeEnd ||= mode !== undefined;
  if (!hasModeEnd) return sounds;
  const ends = new Map<string, BeMusicEvent>();
  const others = new Map<string, BeMusicEvent>();
  for (const { event, normalizedChannel } of events) {
    if (!isPlayableNormalizedChannel(normalizedChannel)) continue;
    const key = `${normalizedChannel}:${beatResolver.eventToBeat(event)}`;
    const value = normalizeObjectKey(event.value, idBase);
    if (endObjects.get(value) !== undefined) {
      ends.set(key, event);
    } else if (!endObjects.has(value)) {
      // Of several ordinary objects the line-order winner sounds; without line order, the last one.
      const current = others.get(key);
      if (current === undefined || overwritten.has(current) || !overwritten.has(event)) others.set(key, event);
    }
  }
  for (const [key, end] of ends) {
    const other = others.get(key);
    if (other === undefined) continue;
    sounds.set(end, other);
    overwritten.delete(end);
    overwritten.add(other);
  }
  return sounds;
}

/**
 * The playable objects a later line of the same measure and channel overwrites at the same beat (the later nonzero
 * object wins, as cmds and beatoraja read duplicate lines). `#LNOBJ` pairs only the objects that remain, the same ones
 * the notes are chosen from (`selectBMSNormalObjects`), so an overwritten end object cannot end a note nor an
 * overwritten start begin one. An object with a line order (`bmsLineOrder`) overwrites those without one, such as a note
 * added in the editor; objects without one overwrite nothing, as before line order was kept.
 */
function collectOverwrittenBMSObjects(
  events: readonly NormalizedChartEvent[],
  beatResolver: BeatResolver,
): Set<BeMusicEvent> {
  const overwritten = new Set<BeMusicEvent>();
  const winners = new Map<string, BeMusicEvent>();
  const unordered: Array<{ event: BeMusicEvent; key: string }> = [];
  for (const { event, normalizedChannel } of events) {
    if (!isPlayableNormalizedChannel(normalizedChannel)) continue;
    const key = `${normalizedChannel}:${beatResolver.eventToBeat(event)}`;
    if (event.bmsLineOrder === undefined) {
      unordered.push({ event, key });
      continue;
    }
    const winner = winners.get(key);
    if (winner === undefined) {
      winners.set(key, event);
    } else if (event.bmsLineOrder > winner.bmsLineOrder!) {
      overwritten.add(winner);
      winners.set(key, event);
    } else {
      overwritten.add(event);
    }
  }
  for (const { event, key } of unordered) if (winners.has(key)) overwritten.add(event);
  return overwritten;
}

/**
 * `#LNTYPE 1`: the objects of a lane start and end a note in turn, as in LR2. Two at one position are a start and an end
 * too, whose note is as short as an ordinary one, so the objects after them keep their part.
 *
 * An `#LNOBJ` object of the lane also ends the note when it comes before the next `5x` / `6x` object, which then starts
 * another: LR2 and beatoraja both read it so. An ordinary note between the start and the `#LNOBJ` object is that
 * object's start instead.
 */
function resolveBMSLongNotesType1(
  events: ResolvedBMSLongNoteEvent[],
  laneObjects: ReadonlyMap<string, readonly LNOBJLaneObject[]>,
  beatResolver: BeatResolver,
): Omit<BMSLongNoteResolution, 'lnType'> {
  const notes: BMSLongNote[] = [];
  const suppressedTriggerEvents = new Set<BeMusicEvent>();
  const pendingByChannel = new Map<string, BMSLongNote>();
  const nextObjectIndex = new Map<string, number>();
  const end = (note: BMSLongNote, event: BeMusicEvent, beat: number): void => {
    if (beat > note.beat) {
      note.endBeat = beat;
      note.endEvent = event;
    }
    suppressedTriggerEvents.add(event);
    pendingByChannel.delete(note.sourceChannel);
  };
  /** Ends `note` at the `#LNOBJ` object that follows it before `limit`, if one does. */
  const endAtLNOBJ = (note: BMSLongNote, limit: number): boolean => {
    const objects = laneObjects.get(note.channel);
    if (objects === undefined) return false;
    let index = nextObjectIndex.get(note.channel) ?? 0;
    while (index < objects.length && objects[index]!.beat <= note.beat) index += 1;
    nextObjectIndex.set(note.channel, index);
    const next = objects[index];
    if (next === undefined || !next.ends || next.beat >= limit) return false;
    end(note, next.event, next.beat);
    return true;
  };

  for (const item of events) {
    const beat = beatResolver.eventToBeat(item.event);
    const pending = pendingByChannel.get(item.sourceChannel);
    if (pending && !endAtLNOBJ(pending, beat)) {
      end(pending, item.event, beat);
      continue;
    }
    const note: BMSLongNote = {
      event: item.event,
      sourceChannel: item.sourceChannel,
      channel: item.channel,
      beat,
    };
    notes.push(note);
    pendingByChannel.set(item.sourceChannel, note);
  }
  for (const note of pendingByChannel.values()) endAtLNOBJ(note, Number.POSITIVE_INFINITY);

  return { notes, suppressedTriggerEvents };
}

function prepareNormalizedChartEvents(events: ReadonlyArray<BeMusicEvent>): NormalizedChartEvent[] {
  const prepared: NormalizedChartEvent[] = [];
  for (const event of sortEvents(events as BeMusicEvent[])) {
    prepared.push({
      event,
      normalizedChannel: normalizeChannel(event.channel),
    });
  }
  return prepared;
}

function prepareResolvedBMSLongNoteEvents(
  events: ReadonlyArray<BeMusicEvent>,
  base: 36 | 62 = 36,
): ResolvedBMSLongNoteEvent[] {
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
      normalizedValue: normalizeObjectKey(event.value, base),
    });
  }
  return prepared;
}

/** The `lane:beat` of every `5x` / `6x` object: by its beat, so the same position on a finer grid is the same. */
function collectLegacyLongNotePositions(
  events: ReadonlyArray<NormalizedChartEvent>,
  beatResolver: BeatResolver,
): Set<string> {
  const keys = new Set<string>();
  for (const { event, normalizedChannel } of events) {
    const playableChannel = mapBMSLongNoteNormalizedChannelToPlayable(normalizedChannel);
    if (playableChannel !== undefined) keys.add(`${playableChannel}:${beatResolver.eventToBeat(event)}`);
  }
  return keys;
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

function resolveBMSLongNoteType(
  json: BeMusicJSON,
  events: ResolvedBMSLongNoteEvent[],
  options: ResolveBMSLongNotesOptions,
): 1 | 2 {
  if (json.bms.lnType === 1 || json.bms.lnType === 2) {
    return json.bms.lnType;
  }
  if (options.inferLNTypeWhenMissing !== true) {
    return 1;
  }
  return inferBMSLongNoteType(events);
}

function inferBMSLongNoteType(events: ResolvedBMSLongNoteEvent[]): 1 | 2 {
  for (const channelEvents of groupResolvedLongNoteEventsBySourceChannel(events).values()) {
    let previous: BeMusicEvent | undefined;
    let previousValue: string | undefined;
    let continuationCount = 0;
    for (const item of channelEvents) {
      if (previous && previousValue === item.normalizedValue && isBMSLongNoteType2Continuation(previous, item.event)) {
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
      previousValue = item.normalizedValue;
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
