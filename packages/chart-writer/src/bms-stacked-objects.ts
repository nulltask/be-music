import { createBeatResolver, isPlayableChannel, resolveChart, resolveLNOBJLongNotes } from '@be-music/chart-model';
import {
  LRX_TICKS_PER_BEAT,
  normalizeChannel,
  normalizeObjectKey,
  resolveBMSBase,
  type BeMusicEvent,
  type BeMusicJSON,
} from '@be-music/chart-source';
import type { ChartExportDiagnosticHandler } from './diagnostics.ts';

/**
 * How BMS holds the notes of a chart that share a lane and time. A BMS lane has one object at a position and one long note
 * at a time, where bmson layers the sounds of several notes on one and lets long notes run into each other, and Be-Music
 * JSON or an edited BMS chart can hold several objects at one position.
 */
export interface BMSNotePlacement {
  /** Notes the player leaves out: a bmson note as long as no other at its place counts, and a sound that is there twice. */
  readonly omitted: ReadonlySet<BeMusicEvent>;
  /** Notes that only add their sound, to the one played at their place or during a long note: BMS plays them in the background. */
  readonly background: ReadonlySet<BeMusicEvent>;
  /** The new length, in pulses, of each long note that reached the next note on its lane. */
  readonly shortened: ReadonlyMap<BeMusicEvent, number>;
}

interface PlacedNote {
  readonly event: BeMusicEvent;
  readonly beat: number;
  /** In pulses; 0 for a tap. */
  readonly length: number;
}

/** The length of a bmson or LRX note in pulses, 0 for a tap. */
export function sourceNoteLength(json: BeMusicJSON, event: BeMusicEvent): number {
  const length = json.sourceFormat === 'lrx' ? event.lrx?.length : event.bmson?.l;
  return typeof length === 'number' && Number.isFinite(length) && length > 0 ? length : 0;
}

/** The pulses a beat has in the source's note lengths. */
export function sourcePulsesPerBeat(json: BeMusicJSON): number {
  if (json.sourceFormat === 'lrx') return LRX_TICKS_PER_BEAT;
  const resolution = Math.floor(json.bmson.info.resolution ?? 240);
  return resolution > 0 ? resolution : 240;
}

/** What the player makes of the lane objects of a BMS chart or Be-Music JSON. */
interface HeardObjects {
  readonly judged: ReadonlySet<BeMusicEvent>;
  /** The objects that end an `#LNOBJ` long note. */
  readonly longNoteEnds: ReadonlySet<BeMusicEvent>;
  /** The objects that only sound, in the background. */
  readonly sounded: ReadonlySet<BeMusicEvent>;
  /** The end sounds of KaleidBeat long notes, which share a place with the end object on another line. */
  readonly endSounds: ReadonlySet<BeMusicEvent>;
}

function resolveHeardObjects(json: BeMusicJSON): HeardObjects {
  const { notes, shadowedNotes } = resolveChart(json);
  const { endEvents, endSoundEvents } = resolveLNOBJLongNotes(json);
  return {
    judged: new Set(notes.map(({ event }) => event)),
    longNoteEnds: endEvents,
    sounded: new Set(shadowedNotes.map(({ event }) => event)),
    endSounds: endSoundEvents,
  };
}

/**
 * Places the notes of a chart on BMS lanes as the player resolves them (`resolveJudgedNotes`): of the notes at one place
 * bmson plays the first sound channel's with the sounds of those as long as it, LRX a long note before a tap with the
 * other sounds in the background. Of the objects of Be-Music JSON, or of a BMS chart where no line order is known (a note
 * added in the editor), the one with the lowest id is judged and the others sound in the background; where the order is
 * known, the object lines keep the last.
 *
 * A BMS lane takes no note until the long note before it has ended. bmson plays a note there in the background, and so
 * does the BMS chart. LRX and Be-Music JSON judge it: a long note ends one pulse before a long note that starts there, or
 * a tap at its end, and a tap inside becomes a background sound.
 */
export function placeNotesForBMS(json: BeMusicJSON, report?: ChartExportDiagnosticHandler): BMSNotePlacement {
  const { eventToBeat } = createBeatResolver(json);
  const lanes = new Map<string, PlacedNote[]>();
  for (const event of json.events) {
    const channel = normalizeChannel(event.channel);
    if (!isPlayableChannel(channel) || event.bmson?.up === true) continue;
    const note = { event, beat: eventToBeat(event), length: sourceNoteLength(json, event) };
    const lane = lanes.get(channel);
    if (lane === undefined) lanes.set(channel, [note]);
    else lane.push(note);
  }

  const omitted = new Set<BeMusicEvent>();
  const background = new Set<BeMusicEvent>();
  const shortened = new Map<BeMusicEvent, number>();
  const pulsesPerBeat = sourcePulsesPerBeat(json);
  let heard: HeardObjects | undefined;
  let notesInLongNotes = 0;
  // bmson plays these in the background too.
  const covered: ReadonlySet<BeMusicEvent> =
    json.sourceFormat === 'bmson' && json.events.some((event) => sourceNoteLength(json, event) > 0)
      ? resolveChart(json).coveredBmsonEvents
      : new Set();
  if (covered.size > 0)
    for (const [channel, lane] of lanes)
      lanes.set(
        channel,
        lane.filter(({ event }) => !covered.has(event)),
      );
  for (const lane of lanes.values()) {
    lane.sort((left, right) => left.beat - right.beat || compareText(left.event.value, right.event.value));
    let previousLongNote: PlacedNote | undefined;
    for (let start = 0, end = 0; start < lane.length; start = end) {
      while (end < lane.length && lane[end]!.beat === lane[start]!.beat) end += 1;
      const stack = lane.slice(start, end);
      let played = (json.sourceFormat === 'lrx' && stack.find(({ length }) => length > 0)) || stack[0]!;
      if (stack.length > 1 && json.sourceFormat !== 'bmson' && json.sourceFormat !== 'lrx') {
        if (json.sourceFormat === 'bms' && stack.some(({ event }) => event.bmsLineOrder !== undefined)) continue;
        const { judged, longNoteEnds, sounded, endSounds } = (heard ??= resolveHeardObjects(json));
        // An end object and its end sound go on a line each.
        if (stack.some(({ event }) => endSounds.has(event))) continue;
        const firstOf = (events: ReadonlySet<BeMusicEvent>) => stack.find(({ event }) => events.has(event));
        // A note on the end of a long note does not play.
        played = firstOf(longNoteEnds) ?? firstOf(judged) ?? firstOf(sounded) ?? played;
        for (const { event } of stack) {
          if (event === played.event) continue;
          (sounded.has(event) ? background : omitted).add(event);
        }
      } else {
        const sounds = new Set([played.event.value]);
        for (const { event, length } of stack) {
          if (event === played.event) continue;
          const sounded = json.sourceFormat === 'lrx' || length === played.length;
          if (!sounded || sounds.has(event.value)) omitted.add(event);
          else background.add(event);
          if (sounded) sounds.add(event.value);
        }
      }
      if (previousLongNote !== undefined) {
        const distance = Math.round((played.beat - previousLongNote.beat) * pulsesPerBeat);
        if (distance <= previousLongNote.length) {
          if ((played.length === 0 && distance < previousLongNote.length) || distance < 2) {
            background.add(played.event);
            notesInLongNotes += 1;
            continue;
          }
          shortened.set(previousLongNote.event, distance - 1);
        }
      }
      previousLongNote = played.length > 0 ? played : undefined;
    }
  }

  // The other sounds of an LRX, BMS or Be-Music JSON chart play in the background there too, so nothing is lost.
  if (background.size > 0 && json.sourceFormat === 'bmson')
    report?.({
      code: 'layered-note',
      message: `${background.size} sound(s) are layered on another note, which BMS cannot hold: each plays in the background (channel 01), whether or not the note is hit.`,
    });
  if (shortened.size > 0)
    report?.({
      code: 'long-note-overlap',
      message: `${shortened.size} long note(s) reach the next note on their lane, which BMS cannot hold: each ends just before that note.`,
    });
  if (notesInLongNotes > 0)
    report?.({
      code: 'long-note-overlap',
      message: `${notesInLongNotes} note(s) lie inside a long note on their lane, which BMS cannot hold: the long note stays, and each plays in the background (channel 01).`,
    });
  for (const event of covered) background.add(event);
  return { omitted, background, shortened };
}

function compareText(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

const OBJECT_ID_DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/**
 * The stops of a bmson or LRX chart on one pulse add up, where BMS plays the last `#STOPxx` at a position: such stops
 * become one of their whole length. A BMS chart, or one without two stops at one place, stays as it is.
 */
export function mergeStopsForBMS(json: BeMusicJSON): BeMusicJSON {
  if (json.sourceFormat === 'bms') return json;
  const { eventToBeat } = createBeatResolver(json);
  const base = resolveBMSBase(json);
  const unitsOf = ({ value }: BeMusicEvent): number => {
    const units = json.resources.stop[normalizeObjectKey(value, base, json.sourceFormat === 'bmson')] ?? 0;
    return Number.isFinite(units) && units > 0 ? units : 0;
  };
  const stops = new Map<number, BeMusicEvent[]>();
  for (const event of json.events) {
    if (normalizeChannel(event.channel) !== '09') continue;
    const beat = eventToBeat(event);
    const stack = stops.get(beat);
    if (stack === undefined) stops.set(beat, [event]);
    else stack.push(event);
  }
  const stacks = [...stops.values()].filter((stack) => stack.length > 1);
  if (stacks.length === 0) return json;

  const stop = { ...json.resources.stop };
  const keys = new Map(Object.entries(stop).map(([key, units]) => [units, key]));
  let next = 1;
  const keyOf = (units: number): string => {
    let key = keys.get(units);
    if (key === undefined) {
      const idAt = (slot: number): string =>
        OBJECT_ID_DIGITS[Math.floor(slot / base)]! + OBJECT_ID_DIGITS[slot % base]!;
      while (next < base ** 2 && stop[idAt(next)] !== undefined) next += 1;
      if (next === base ** 2)
        throw new RangeError('Cannot export the stops of this chart to BMS: no two-character #STOP ID is left.');
      key = idAt(next);
      stop[key] = units;
      keys.set(units, key);
    }
    return key;
  };
  const merged = new Map<BeMusicEvent, BeMusicEvent | undefined>();
  for (const stack of stacks) {
    const sum = stack.reduce((total, event) => total + unitsOf(event), 0);
    // Fractions of a unit that make a whole number together may miss it by a float step.
    const units = Math.abs(sum - Math.round(sum)) < 1e-6 ? Math.round(sum) : sum;
    for (const event of stack) merged.set(event, undefined);
    if (units > 0) merged.set(stack[0]!, { ...stack[0]!, value: keyOf(units) });
  }
  return {
    ...json,
    resources: { ...json.resources, stop },
    events: json.events.flatMap((event) => (merged.has(event) ? (merged.get(event) ?? []) : event)),
  };
}
