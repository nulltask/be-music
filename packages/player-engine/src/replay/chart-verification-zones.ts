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

/** What the zone starting at one object can be, and the object the next zone starts at. */
interface ZoneStep {
  end: DocumentTime;
  next: number;
}

/**
 * What the zone starting at `objects[index]` can be. The document holds one object for several of a channel at one
 * position (the end of a bmson zone where the next one starts), so an object may also be there twice. `gapSlackBeats`
 * is how far the distance of two objects may be off by the document's snapped measure lengths.
 */
function stepsFrom(
  objects: readonly DocumentZoneObject[],
  index: number,
  gapSlackBeats: (from: DocumentZoneObject, to: DocumentZoneObject) => number,
): ZoneStep[] {
  const start = objects[index]!;
  const next = objects[index + 1];
  const steps: ZoneStep[] = [];
  if (next !== undefined && (start.paired || next.ends))
    steps.push({ end: next.at, next: index + 1 }, { end: next.at, next: index + 2 });
  if (start.paired) {
    steps.push({ end: start.tail, next: index + 1 });
    return steps;
  }
  let last = index;
  for (; last + 1 < objects.length; last += 1) {
    const [from, to] = [objects[last]!, objects[last + 1]!];
    const gap = to.beat - from.beat;
    const slack = gapSlackBeats(from, to);
    if (gap > 1 + slack + BEAT_EPSILON) break;
    if (slack > 0 && gap > 1 - slack) steps.push({ end: from.tail, next: last + 1 });
  }
  steps.push({ end: objects[last]!.tail, next: last + 1 });
  return steps;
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
    const zones = recorded.filter((zone) => sourceColumn(zone) === column);
    for (const paired of [false, true]) {
      const chain = objects.filter((object) => object.column === column && object.paired === paired);
      const steps = chain.map((object, index) => {
        const zone = zones.find(({ timeUs }) => matches(timeUs, object.at));
        const hidden =
          freeZoneNotes.some((note) => note.column === column && matches(note.at.timeUs, object.at)) ||
          (zone !== undefined &&
            objects.some(
              (other) => other.column === column && other.paired !== paired && matches(other.at.timeUs, object.at),
            ));
        return stepsFrom(chain, index, gapSlackBeats)
          .map(({ end, next }) => ({ next, zone: matches(zone?.endTimeUs, end) ? zone : undefined }))
          .filter((step) => step.zone !== undefined || hidden);
      });
      // Which objects a zone can start at, from the first on, and from which ones the rest of the zones follow.
      const reached = new Set([0]);
      for (const [index, options] of steps.entries())
        if (reached.has(index)) for (const { next } of options) reached.add(next);
      if (!reached.has(chain.length)) {
        const stuck = chain[Math.max(...[...reached].filter((index) => index < chain.length))]!;
        return `lane ${column}: the zone from ${Math.round(stuck.at.timeUs)} us is not the document's`;
      }
      const completes = new Set([chain.length]);
      for (let index = chain.length - 1; index >= 0; index -= 1)
        if (steps[index]!.some(({ next }) => completes.has(next))) completes.add(index);
      for (const [index, options] of steps.entries())
        if (reached.has(index))
          for (const { next, zone } of options) if (zone !== undefined && completes.has(next)) placed.add(zone);
    }
  }
  const extra = recorded.find((zone) => !placed.has(zone));
  return extra === undefined ? undefined : `lane ${sourceColumn(extra)}: a zone at ${extra.timeUs} us, document none`;
}

/**
 * Whether a recorded note is marked as the inner note of a zone (`zoneInner`) exactly when it is one: a charted tap
 * inside a zone of its source lane that is played on a lane with a zone at that time (`linkJudgedZones`). A mark
 * outside every zone changes nothing, and a `#CONDITIONAL` branch not looked at here can explain it.
 */
export function marksZoneInner(
  note: ReplayNote,
  sourceLane: string,
  chartedTap: boolean,
  zones: readonly ReplayNote[],
): boolean {
  const inside = (lane: string, columnOf: (zone: ReplayNote) => string): boolean =>
    zones.some(
      (zone) =>
        judgedZoneLane(columnOf(zone)) === lane && zone.timeUs <= note.timeUs && note.timeUs <= (zone.endTimeUs ?? 0),
    );
  if (!inside(note.channel, (zone) => zone.channel)) return true;
  const inner = chartedTap && note.type === 'normal' && inside(sourceLane, sourceColumn);
  return (note.zoneInner === true) === inner;
}
