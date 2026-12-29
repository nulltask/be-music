import { judgedZoneLane } from '../ruleset/judged-zone.ts';
import type { ReplayNote } from './format.ts';

/**
 * The judged FREE ZONEs of a replay against its play document (`chart-verification.ts`). The document lists the
 * objects that place the zones, not the zones, so this builds them again by the rules of `resolveJudgedNotes` in
 * `@be-music/chart-model`.
 */

/** A time computed from the document, and how far a recorded one may lie from it. */
export interface DocumentTime {
  timeUs: number;
  toleranceUs: number;
}

/** An object of the document that places a zone (KaleidBeat's `SF`-`SI`). */
export interface DocumentZoneObject {
  /** The FREE ZONE column the zone is drawn on. */
  column: string;
  /** `SG` / `SI`: two objects in a row are the start and the end of a zone. `SF` / `SH` objects merge by distance. */
  paired: boolean;
  /** The `#LNOBJ` object, which ends the zone the object before it starts. */
  ends: boolean;
  measure: number;
  beat: number;
  at: DocumentTime;
  /** One beat after the object. */
  tail: DocumentTime;
}

const BEAT_EPSILON = 1e-9;

const matches = (recordedUs: number | undefined, { timeUs, toleranceUs }: DocumentTime): boolean =>
  recordedUs !== undefined && Math.abs(recordedUs - timeUs) <= toleranceUs;

const sourceColumn = (zone: ReplayNote): string => zone.sourceChannel ?? zone.channel;

/** The first index from 0 to `count` that `reached` holds for, given that it holds for every index after one it does. */
function firstIndex(count: number, reached: (index: number) => boolean): number {
  let [low, high] = [0, count];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (reached(middle)) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** Looks up the item closest to a time. */
function closestBy<T>(items: readonly T[], timeOf: (item: T) => number): (timeUs: number) => T | undefined {
  const sorted = [...items].sort((left, right) => timeOf(left) - timeOf(right));
  return (timeUs) => {
    const index = firstIndex(sorted.length, (at) => timeOf(sorted[at]!) >= timeUs);
    const [before, after] = [sorted[index - 1], sorted[index]];
    if (before === undefined || after === undefined) return before ?? after;
    return timeUs - timeOf(before) < timeOf(after) - timeUs ? before : after;
  };
}

/** What is recorded where an object of the document stands. */
interface RecordedStart {
  zone?: ReplayNote;
  /** Whether the zone starting there may be missing, or be another one. */
  hidden: boolean;
}

/**
 * Follows the zones the objects of one channel place through the recorded ones, from the first object to the last, and
 * adds those it passes to `placed`. Returns the object no zone leads on from, if there is one.
 *
 * A zone ends on the next object (a pair, or `#LNOBJ`), where the next zone may start too: the document holds one
 * object for several of a channel at one position (the end of a bmson zone where the next one starts). Otherwise it
 * ends one beat after the last object it merges. `gapSlackBeats` is how far the distance of two objects may be off by
 * the document's snapped measure lengths, so there may be several such objects; they are handled as a range, which
 * keeps the work in proportion to the number of objects.
 */
function followZones(
  objects: readonly DocumentZoneObject[],
  starts: readonly RecordedStart[],
  gapSlackBeats: (from: DocumentZoneObject, to: DocumentZoneObject) => number,
  placed: Set<ReplayNote>,
): DocumentZoneObject | undefined {
  const count = objects.length;
  // Whether a zone may end one beat after an object, and the last object a zone from there on can merge.
  const mayEnd: boolean[] = [];
  const lastMerged: number[] = [];
  // The recorded ends one beat after an object can stand for, kept in order whatever the tolerances.
  const earliest: number[] = [];
  const latest: number[] = [];
  for (let index = count - 1; index >= 0; index -= 1) {
    const [from, to] = [objects[index]!, objects[index + 1]];
    const slack = to === undefined ? 0 : gapSlackBeats(from, to);
    const gap = to === undefined ? Number.POSITIVE_INFINITY : to.beat - from.beat;
    const apart = from.paired || gap > 1 + slack + BEAT_EPSILON;
    mayEnd[index] = apart || (slack > 0 && gap > 1 - slack);
    lastMerged[index] = apart ? index : lastMerged[index + 1]!;
    earliest[index] = Math.min(
      from.tail.timeUs - from.tail.toleranceUs,
      earliest[index + 1] ?? Number.POSITIVE_INFINITY,
    );
  }
  for (const [index, { tail }] of objects.entries())
    latest[index] = Math.max(tail.timeUs + tail.toleranceUs, latest[index - 1] ?? Number.NEGATIVE_INFINITY);

  const steps = starts.map(({ zone, hidden }, index) => {
    const next = objects[index + 1];
    const pairs = next !== undefined && (objects[index]!.paired || next.ends);
    const endUs = zone?.endTimeUs;
    const endsOnNext = pairs && matches(endUs, next.at);
    // The objects the recorded zone may end one beat after: from `from` up to but not including `to`.
    let [from, to] = [index, index];
    if (endUs !== undefined) {
      from = Math.max(
        index,
        firstIndex(count, (at) => latest[at]! >= endUs),
      );
      to = Math.min(
        lastMerged[index]! + 1,
        firstIndex(count, (at) => earliest[at]! > endUs),
      );
    }
    return { zone, hidden, pairs, endsOnNext, from, to };
  });

  // Which objects a zone can start at, from the first on. `opened` counts the ranges that begin and end at an object.
  const reached = Array.from<boolean>({ length: count + 2 }).fill(false);
  reached[0] = true;
  const opened = Array.from<number>({ length: count + 2 }).fill(0);
  let open = 0;
  let last = 0;
  for (const [index, { hidden, pairs, endsOnNext, from, to }] of steps.entries()) {
    if (reached[index]) {
      last = index;
      if (endsOnNext || (hidden && pairs)) reached[index + 1] = reached[index + 2] = true;
      const [first, end] = hidden ? [index, lastMerged[index]! + 1] : [from, to];
      if (first < end) {
        opened[first]! += 1;
        opened[end]! -= 1;
      }
    }
    open += opened[index]!;
    if (open > 0 && mayEnd[index]) reached[index + 1] = true;
  }
  if (!reached[count]) return objects[last];

  // From which ones the rest of the zones follow. `ending` counts the ends from an object on that lead to the last one.
  const completes = Array.from<boolean>({ length: count + 2 }).fill(false);
  completes[count] = true;
  const ending = Array.from<number>({ length: count + 2 }).fill(0);
  for (let index = count - 1; index >= 0; index -= 1) {
    const { zone, hidden, pairs, endsOnNext, from, to } = steps[index]!;
    ending[index] = ending[index + 1]! + (mayEnd[index] && completes[index + 1] ? 1 : 0);
    const nextCompletes = completes[index + 1]! || completes[index + 2]!;
    const zoneCompletes = (endsOnNext && nextCompletes) || (from < to && ending[from]! > ending[to]!);
    completes[index] =
      zoneCompletes || (hidden && ((pairs && nextCompletes) || ending[index]! > ending[lastMerged[index]! + 1]!));
    if (reached[index] && zoneCompletes && zone !== undefined) placed.add(zone);
  }
  return undefined;
}

/**
 * Checks that the recorded zones (`ReplayNote.zone`) are the zones the document's objects place, from start to end, and
 * says what is wrong otherwise. Zones and FREE ZONE notes that start together on a column play as one of them, so a zone
 * may be missing where one of `freeZoneNotes` starts, or a zone of the column's other channel is recorded instead.
 */
export function findZoneMismatch(
  recorded: readonly ReplayNote[],
  objects: readonly DocumentZoneObject[],
  freeZoneNotes: readonly { column: string; at: DocumentTime }[],
  gapSlackBeats: (from: DocumentZoneObject, to: DocumentZoneObject) => number,
): string | undefined {
  const starts = new Set<string>();
  for (const zone of recorded) {
    const start = `${sourceColumn(zone)}:${zone.timeUs}`;
    if (starts.has(start)) return `lane ${sourceColumn(zone)}: two zones at ${zone.timeUs} us`;
    starts.add(start);
  }
  const placed = new Set<ReplayNote>();
  for (const column of new Set(objects.map((object) => object.column))) {
    const zoneAt = closestBy(
      recorded.filter((zone) => sourceColumn(zone) === column),
      (zone) => zone.timeUs,
    );
    const noteAt = closestBy(
      freeZoneNotes.filter((note) => note.column === column),
      (note) => note.at.timeUs,
    );
    for (const paired of [false, true]) {
      const channel = objects.filter((object) => object.column === column && object.paired === paired);
      const otherAt = closestBy(
        objects.filter((object) => object.column === column && object.paired !== paired),
        (object) => object.at.timeUs,
      );
      const starts = channel.map(({ at }): RecordedStart => {
        const closest = zoneAt(at.timeUs);
        const zone = matches(closest?.timeUs, at) ? closest : undefined;
        const hidden =
          matches(noteAt(at.timeUs)?.at.timeUs, at) ||
          (zone !== undefined && matches(otherAt(at.timeUs)?.at.timeUs, at));
        return { zone, hidden };
      });
      const stuck = followZones(channel, starts, gapSlackBeats, placed);
      if (stuck !== undefined)
        return `lane ${column}: the zone from ${Math.round(stuck.at.timeUs)} us is not the document's`;
    }
  }
  const extra = recorded.find((zone) => !placed.has(zone));
  return extra === undefined ? undefined : `lane ${sourceColumn(extra)}: a zone at ${extra.timeUs} us, document none`;
}

/** Whether a zone covers a lane at a time, each zone on the lane of the column `columnOf` gives it. */
function zoneCover(
  zones: readonly ReplayNote[],
  columnOf: (zone: ReplayNote) => string,
): (lane: string, timeUs: number) => boolean {
  const spans = new Map<string | undefined, { from: number; to: number }[]>();
  for (const zone of [...zones].sort((left, right) => left.timeUs - right.timeUs)) {
    const lane = judgedZoneLane(columnOf(zone));
    const list = spans.get(lane) ?? [];
    spans.set(lane, list);
    const [last, from, to] = [list.at(-1), zone.timeUs, zone.endTimeUs ?? 0];
    if (last !== undefined && from <= last.to) last.to = Math.max(last.to, to);
    else if (from <= to) list.push({ from, to });
  }
  return (lane, timeUs) => {
    const list = spans.get(lane) ?? [];
    const span = list[firstIndex(list.length, (at) => list[at]!.from > timeUs) - 1];
    return span !== undefined && timeUs <= span.to;
  };
}

/**
 * Answers whether a recorded note is marked as the inner note of a zone (`zoneInner`) exactly when it is one: a charted
 * tap inside a zone of its source lane that is played on a lane with a zone at that time (`linkJudgedZones`). A marked
 * note is left out of the note count, so a mark outside every zone is wrong too, unless a zone of a `#CONDITIONAL`
 * branch, which is not looked at here, can explain it (`hasBranches`).
 */
export function zoneInnerCheck(
  zones: readonly ReplayNote[],
  hasBranches: boolean,
): (note: ReplayNote, sourceLane: string, chartedTap: boolean) => boolean {
  const played = zoneCover(zones, (zone) => zone.channel);
  const charted = zoneCover(zones, sourceColumn);
  return (note, sourceLane, chartedTap) => {
    if (!played(note.channel, note.timeUs)) return hasBranches || note.zoneInner !== true;
    const inner = chartedTap && note.type === 'normal' && charted(sourceLane, note.timeUs);
    return (note.zoneInner === true) === inner;
  };
}

/** Answers whether a zone recorded on a source column starts at a time. */
export function zoneStartCheck(zones: readonly ReplayNote[]): (column: string, at: DocumentTime) => boolean {
  const byColumn = new Map<string, (timeUs: number) => ReplayNote | undefined>();
  for (const column of new Set(zones.map(sourceColumn)))
    byColumn.set(
      column,
      closestBy(
        zones.filter((zone) => sourceColumn(zone) === column),
        (zone) => zone.timeUs,
      ),
    );
  return (column, at) => matches(byColumn.get(column)?.(at.timeUs)?.timeUs, at);
}
