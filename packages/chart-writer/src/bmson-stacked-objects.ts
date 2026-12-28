import {
  isHeldLongNote,
  isPlayableChannel,
  mapBMSLongNoteChannelToPlayable,
  resolveChart,
  type ResolvedNote,
} from '@be-music/chart-model';
import { normalizeChannel, type BeMusicEvent, type BeMusicJSON } from '@be-music/chart-source';

/** How bmson holds the notes of a chart of another format that share a lane and time, or lie in one another. */
export interface BmsonNotePlacement {
  /** The objects that only sound. */
  readonly background: ReadonlySet<BeMusicEvent>;
  /** The end sounds of KaleidBeat long notes, which bmson marks with `up`. */
  readonly endSounds: ReadonlySet<BeMusicEvent>;
  /** The objects that do not play at all. */
  readonly silent: ReadonlySet<BeMusicEvent>;
  /** The pulse where each long note that reached the next note on its lane ends instead. */
  readonly ends: ReadonlyMap<BeMusicEvent, number>;
  /** How many judged notes went to the background because a long note of their lane covers them. */
  readonly coveredNotes: number;
}

/**
 * Finds how bmson holds the notes of a BMS or LRX chart or Be-Music JSON.
 *
 * - Objects at one position: bmson plays the first sound channel's note with the sounds of the others, so they must not
 *   stay on the lane. A tap at the start of a long note only sounds (`shadowedNotes`), and an object a later line
 *   replaces, with a note or an `#LNOBJ` end, does not play at all. The object on a `#CNOBJ` / `#HCNOBJ` / `#HLNOBJ` end
 *   is that long note's end sound.
 * - A BMS object that a long note of its lane covers does not play, where bmson would play its sound.
 * - bmson has no note at the end of a long note or inside it. LRX and Be-Music JSON do, and so does the end of an
 *   `#LNTYPE 2` run: the long note ends one pulse before a long note that starts there, or a tap at its end. A tap inside
 *   becomes a background sound.
 */
export function placeNotesForBmson(
  json: BeMusicJSON,
  sortedEvents: readonly BeMusicEvent[],
  eventToBeat: (event: BeMusicEvent) => number,
  /** The objects that are part of the long note they end. */
  endEvents: ReadonlySet<BeMusicEvent>,
  /** Of the output. */
  pulsesPerBeat: number,
): BmsonNotePlacement {
  const background = new Set<BeMusicEvent>();
  const endSounds = new Set<BeMusicEvent>();
  const silent = new Set<BeMusicEvent>();
  const none: BmsonNotePlacement = { background, endSounds, silent, ends: new Map(), coveredNotes: 0 };
  if (json.sourceFormat === 'bmson') return none;
  const stacks = new Map<string, BeMusicEvent[]>();
  const lanes = new Map<string, { notes: BeMusicEvent[]; hasLongNotes: boolean }>();
  for (const event of sortedEvents) {
    const channel = normalizeChannel(event.channel);
    const lane = mapBMSLongNoteChannelToPlayable(channel) ?? channel;
    if (!isPlayableChannel(lane)) continue;
    let objects = lanes.get(lane);
    if (objects === undefined) lanes.set(lane, (objects = { notes: [], hasLongNotes: false }));
    if (lane === channel) objects.notes.push(event);
    if (lane !== channel || event.lrx?.length || event.bmson?.l) objects.hasLongNotes = true;
    const place = `${lane}:${eventToBeat(event)}`;
    const stack = stacks.get(place);
    if (stack === undefined) stacks.set(place, [event]);
    else stack.push(event);
  }
  const stacked = [...stacks.values()].filter((stack) => stack.length > 1);
  const withLongNotes = [...lanes.values()].filter((lane) => lane.hasLongNotes);
  if (stacked.length === 0 && withLongNotes.length === 0) return none;
  const { notes, shadowedNotes } = resolveChart(json);
  for (const { endSoundEvent } of notes) if (endSoundEvent !== undefined) endSounds.add(endSoundEvent);
  const played = new Set(notes.map(({ event }) => event));
  const sounded = new Set(shadowedNotes.map(({ event }) => event));
  for (const stack of stacked) {
    if (!stack.some((event) => played.has(event) || endEvents.has(event))) continue;
    for (const event of stack) {
      if (endEvents.has(event)) continue;
      if (sounded.has(event)) background.add(event);
      else if (!played.has(event) && !endSounds.has(event)) silent.add(event);
    }
  }
  if (json.sourceFormat === 'bms')
    for (const event of withLongNotes.flatMap((lane) => lane.notes))
      if (!played.has(event) && !sounded.has(event) && !endEvents.has(event) && !endSounds.has(event))
        silent.add(event);
  const { ends, covered } = separateLongNotes(notes, pulsesPerBeat);
  for (const event of covered) background.add(event);
  return { background, endSounds, silent, ends, coveredNotes: covered.length };
}

/** The ends of the long notes that reach the next note on their lane, and the notes that must leave the lane. */
function separateLongNotes(
  notes: readonly ResolvedNote[],
  pulsesPerBeat: number,
): { ends: Map<BeMusicEvent, number>; covered: BeMusicEvent[] } {
  const ends = new Map<BeMusicEvent, number>();
  const covered: BeMusicEvent[] = [];
  const held = new Map<string, { event: BeMusicEvent; start: number; end: number }>();
  const pulseOf = (beat: number): number => Math.round(beat * pulsesPerBeat);
  for (const note of notes) {
    const start = pulseOf(note.beat);
    const before = held.get(note.channel);
    const isLongNote = isHeldLongNote(note);
    if (before !== undefined && start <= before.end) {
      if ((!isLongNote && start < before.end) || start - before.start < 2) {
        covered.push(note.event);
        continue;
      }
      ends.set(before.event, start - 1);
    }
    if (isLongNote) held.set(note.channel, { event: note.event, start, end: pulseOf(note.endBeat!) });
    else held.delete(note.channel);
  }
  return { ends, covered };
}
