import type { LongNoteMode } from '@be-music/chart-model';
import type { BeMusicEvent, LRXEventExtensions, PreparedEvent } from '@be-music/chart-source';

/** One object of the stitched chart before it is laid on the grid. */
export interface StitchedObject {
  seconds: number;
  channel: string;
  value: string;
  stage: number;
  bmson?: BeMusicEvent['bmson'];
  /** Which part of its sound the object plays in its stage, for bmson output, and the mode of a long note in BMS output. */
  prepared?: PreparedEvent;
  /** An LRX stage's per-note values, carried into an LRX course (a long note's `length` is set on the grid). */
  lrx?: LRXEventExtensions;
  endSeconds?: number;
  /** On the start of a long note, dummy or not: the mode its stage gives it, or `open` when the stage names none. */
  longNoteMode?: LongNoteMode | 'open';
  /** The order of a mine's line in its stage: of several at one position, the first one counts. */
  bmsLineOrder?: number;
}

/** What an object of a stage has beside its time, its channel and its value; the times are in seconds of the stage. */
export type StageObjectFields = Omit<StitchedObject, 'seconds' | 'channel' | 'value' | 'stage'>;

/** Adds an object of a stage to the stitched ones. Returns false when `value` found no key. */
export type AddStageObject = (
  seconds: number,
  channel: string,
  value: string | undefined,
  fields?: StageObjectFields,
) => boolean;

/** A note of the next stage this close to the previous stage's last note becomes background sound (OpenLR2 L26988). */
const OVERLAP_SECONDS = 0.1;

/** The judged lanes a seam note is compared on: a tap or long-note head on `1x` / `2x`, or `5x` / `6x` heads. */
export function laneOf(object: StitchedObject): string | undefined {
  const bank = object.channel[0];
  if (bank === '1' || bank === '2') return object.channel;
  if (bank === '5') return `1${object.channel[1]}`;
  if (bank === '6') return `2${object.channel[1]}`;
  return undefined;
}

/** Whether an object is on a judged lane ({@link laneOf}). */
function isOnLane({ channel }: StitchedObject): boolean {
  const bank = channel[0];
  return bank === '1' || bank === '2' || bank === '5' || bank === '6';
}

/**
 * LR2's seam rule (OpenLR2 L26988-L27010): a later stage's note before the previous stage's last note (by more than
 * 0.1 s), or within 0.1 s of it on a lane the earlier stages also used within that time, becomes background sound. A
 * long note so converted keeps only its head's sound.
 */
export function convertSeamNotes(objects: StitchedObject[], stageCount: number): void {
  /** The heads of the stage before `stage` that stayed notes, and of all the stages before it. */
  let previous: StitchedObject[] = [];
  const earlierHeads: StitchedObject[] = [];
  for (let stage = 0; stage < stageCount; stage += 1) {
    const heads = noteHeads(objects, stage);
    // LR2 measures from the previous stage's last note head (ops 10-29), not a long-note tail.
    const previousLast = headSpan(previous)?.last;
    if (previousLast === undefined) {
      previous = [...heads.keys()];
      for (const head of previous) earlierHeads.push(head);
      continue;
    }
    const earlier = earlierHeads.filter((object) => object.seconds >= previousLast - OVERLAP_SECONDS);
    const converts = (object: StitchedObject): boolean => {
      if (object.seconds > previousLast + OVERLAP_SECONDS) return false;
      if (Math.abs(object.seconds - previousLast) >= OVERLAP_SECONDS) return object.seconds < previousLast;
      const lane = laneOf(object);
      return earlier.some((other) => laneOf(other) === lane);
    };
    const dropped = new Set<StitchedObject>();
    const droppedEnds = new Set<string>();
    previous = [];
    for (const [head, tail] of heads) {
      if (!converts(head)) {
        previous.push(head);
        continue;
      }
      if (tail !== undefined) dropped.add(tail);
      if (head.endSeconds !== undefined) droppedEnds.add(endKeyOf(head, head.endSeconds));
      head.channel = '01';
    }
    for (const head of previous) earlierHeads.push(head);
    dropObjects(objects, dropped, droppedEnds);
  }
}

/**
 * LR2's lane rule at a seam: a lane takes a note only when it starts after the note before it on the
 * lane has ended (OpenLR2's note load, `realTiming > realTiming_ln`). A note that starts inside another stage's long
 * note is left out: not judged, counted or sounded. Two long notes there would also pair each other's ends in BMS
 * output. What a stage's own notes do to each other is its chart's business.
 */
export function dropNotesInsideLongNotes(objects: StitchedObject[], stageCount: number): void {
  const notes: { head: StitchedObject; tail: StitchedObject | undefined; end: number }[] = [];
  let hasLongNote = false;
  for (let stage = 0; stage < stageCount; stage += 1) {
    // The release sound of a bmson long note goes with that long note.
    for (const [head, tail] of noteHeads(objects, stage)) {
      const end = tail?.seconds ?? head.endSeconds ?? head.seconds;
      notes.push({ head, tail, end });
      if (end > head.seconds) hasLongNote = true;
    }
  }
  if (!hasLongNote) return;
  notes.sort((left, right) => left.head.seconds - right.head.seconds);
  const held = new Map<string, { end: number; stage: number }>();
  const dropped = new Set<StitchedObject>();
  const droppedEnds = new Set<string>();
  for (const { head, tail, end } of notes) {
    const lane = laneOf(head)!;
    const before = held.get(lane);
    if (before !== undefined && before.stage !== head.stage && head.seconds <= before.end) {
      dropped.add(head);
      if (tail !== undefined) dropped.add(tail);
      if (head.endSeconds !== undefined) droppedEnds.add(endKeyOf(head, head.endSeconds));
    } else if (end > head.seconds && (before === undefined || end > before.end)) {
      held.set(lane, { end, stage: head.stage });
    }
  }
  dropObjects(objects, dropped, droppedEnds);
}

/** The end of a long note on its lane, which its release sound shares ({@link dropObjects}). */
function endKeyOf(object: StitchedObject, seconds: number): string {
  return `${object.stage}:${laneOf(object)}:${seconds}`;
}

/** Takes `dropped` out of `objects`, with the release sounds at `droppedEnds`. */
function dropObjects(
  objects: StitchedObject[],
  dropped: ReadonlySet<StitchedObject>,
  droppedEnds: ReadonlySet<string>,
): void {
  if (dropped.size === 0 && droppedEnds.size === 0) return;
  let kept = 0;
  for (const object of objects) {
    if (dropped.has(object)) continue;
    if (object.bmson?.up === true && droppedEnds.has(endKeyOf(object, object.seconds))) continue;
    objects[kept] = object;
    kept += 1;
  }
  objects.length = kept;
}

/** Stitched seconds of a stage's first and last judged note heads (after the seam rule), when it has any. */
export function stageNoteHeads(
  objects: readonly StitchedObject[],
  stage: number,
): { noteHeads?: { first: number; last: number } } {
  const span = headSpan(noteHeads(objects, stage).keys());
  return span !== undefined ? { noteHeads: span } : {};
}

/** The times of the first and last of `heads`, or `undefined` for none. A stage can have more than a call can take. */
function headSpan(heads: Iterable<StitchedObject>): { first: number; last: number } | undefined {
  let first = Number.POSITIVE_INFINITY;
  let last = Number.NEGATIVE_INFINITY;
  for (const { seconds } of heads) {
    first = Math.min(first, seconds);
    last = Math.max(last, seconds);
  }
  return last >= first ? { first, last } : undefined;
}

/**
 * A stage's judged note heads (taps and long-note heads), each with its long-note tail, in time order. As in LR2, the
 * ends of long notes and their release sounds are no notes.
 */
function noteHeads(objects: readonly StitchedObject[], stage: number): Map<StitchedObject, StitchedObject | undefined> {
  const heads = new Map<StitchedObject, StitchedObject | undefined>();
  const open = new Map<string, StitchedObject>();
  const own = objects
    .filter((object) => object.stage === stage && isOnLane(object) && object.bmson?.up !== true)
    .sort((left, right) => left.seconds - right.seconds);
  for (const object of own) {
    const long = object.channel[0] === '5' || object.channel[0] === '6';
    const head = long ? open.get(object.channel) : undefined;
    if (head !== undefined) {
      heads.set(head, object);
      open.delete(object.channel);
      continue;
    }
    heads.set(object, undefined);
    if (long) open.set(object.channel, object);
  }
  return heads;
}
