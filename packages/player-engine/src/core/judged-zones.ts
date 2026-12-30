import type { JudgedZoneLink, TimedPlayableNote } from '../playable-notes.ts';
import { createZoneLookup, judgedZoneLane } from '../ruleset/judged-zone.ts';

/** The notes of a prepared chart {@link linkJudgedZones} reads and rewrites. */
export interface JudgedZoneChart {
  /** Every playable note, FREE ZONE columns included, sorted by time. */
  readonly notes: readonly TimedPlayableNote[];
  /** The judged notes; rewritten in place when the chart has judged zones. */
  readonly scorableNotes: TimedPlayableNote[];
  readonly activeFreeZoneChannels: ReadonlySet<string>;
}

/**
 * Builds the judged FREE ZONEs (KaleidBeat's `SF`-`SI` objects) of a prepared chart from its notes as they are now, so
 * it runs again after anything that moves notes between lanes (a lane option, DP FLIP).
 *
 * Each zone drawn on a FREE ZONE column becomes one note of `scorableNotes`: a silent note of the scratch lane beside
 * the column, at the zone's end, carrying the zone (`TimedPlayableNote.zone`). The taps resolved inside a zone that
 * still sit on that lane within the zone's time are its inner notes and leave `scorableNotes`: a tap inside two zones
 * belongs to the one that starts first. Times compare in whole microseconds, as a replay records them. A chart without
 * such zones is left untouched.
 */
export function linkJudgedZones(chart: JudgedZoneChart): void {
  const columns: TimedPlayableNote[] = [];
  for (const note of chart.notes) {
    if (
      note.judgedZone === true &&
      chart.activeFreeZoneChannels.has(note.channel) &&
      judgedZoneLane(note.channel) !== undefined &&
      typeof note.endSeconds === 'number' &&
      note.endSeconds > note.seconds
    ) {
      columns.push(note);
    }
  }
  const previous = new Map<TimedPlayableNote, TimedPlayableNote>();
  for (const note of chart.scorableNotes) {
    if (note.zone !== undefined) previous.set(note.zone.column, note);
  }
  if (columns.length === 0 && previous.size === 0) return;

  columns.sort((left, right) => left.seconds - right.seconds);
  const zones = columns.map((column) => {
    const link: JudgedZoneLink = { column, inner: [] };
    // The same note object across runs: a host may already hold it.
    const note = previous.get(column) ?? createZoneNote(column, link);
    note.zone = link;
    note.channel = judgedZoneLane(column.channel)!;
    note.beat = column.endBeat ?? column.beat;
    note.seconds = column.endSeconds!;
    return { note, link, startUs: toUs(column.seconds), endUs: toUs(column.endSeconds!) };
  });

  const zoneAt = new Map(
    [...new Set(zones.map((zone) => zone.note.channel))].map((channel) => [
      channel,
      createZoneLookup(zones.filter((zone) => zone.note.channel === channel)),
    ]),
  );
  const inner = new Set<TimedPlayableNote>();
  for (const note of chart.notes) {
    if (note.zoneInner !== true || note.endSeconds !== undefined || note.endBeat !== undefined) continue;
    const zone = zoneAt.get(note.channel)?.(toUs(note.seconds), ({ link }) => !inOtherBranch(link.column, note));
    if (zone === undefined) continue;
    zone.link.inner.push(note);
    inner.add(note);
  }

  const scorable = chart.notes.filter((note) => !chart.activeFreeZoneChannels.has(note.channel) && !inner.has(note));
  for (const zone of zones) scorable.push(zone.note);
  // Stable: a zone's note follows the notes at its end.
  scorable.sort((left, right) => left.seconds - right.seconds);
  chart.scorableNotes.length = 0;
  for (const note of scorable) chart.scorableNotes.push(note);
}

/** Whether two notes are in different branches of one `#CONDITIONAL` block, so no play has both. */
function inOtherBranch(left: TimedPlayableNote, right: TimedPlayableNote): boolean {
  const [a, b] = [left.event.prepared?.conditional, right.event.prepared?.conditional];
  return a !== undefined && b !== undefined && a.block === b.block && a.branch !== b.branch;
}

/** Puts the note of every judged zone where its column ends, after a `#CONDITIONAL` branch moved the columns. */
export function moveJudgedZoneNotes(scorableNotes: readonly TimedPlayableNote[]): void {
  for (const note of scorableNotes) {
    if (note.zone === undefined) continue;
    const { column } = note.zone;
    note.beat = column.endBeat ?? column.beat;
    note.seconds = column.endSeconds ?? column.seconds;
  }
}

/**
 * Links the inner notes again, to the zones in play: {@link linkJudgedZones} links each to a zone of the whole chart, and
 * a `#CONDITIONAL` block can put another zone in its place. As in a chart without blocks, a tap inside two zones belongs
 * to the one that starts first. One that is judged, not in play or in no zone in play stays where it is.
 */
export function relinkZoneInnerNotes(scorableNotes: readonly TimedPlayableNote[]): void {
  const zones = scorableNotes.flatMap((note) =>
    note.zone === undefined
      ? []
      : [{ note, link: note.zone, startUs: toUs(note.zone.column.seconds), endUs: toUs(note.seconds) }],
  );
  const inPlay = zones
    .filter(({ note }) => note.conditionalHidden !== true)
    .sort((left, right) => left.startUs - right.startUs);
  const zoneAt = new Map(
    [...new Set(inPlay.map(({ note }) => note.channel))].map((channel) => [
      channel,
      createZoneLookup(inPlay.filter(({ note }) => note.channel === channel)),
    ]),
  );
  const linked = new Map<JudgedZoneLink, TimedPlayableNote[]>(zones.map(({ link }) => [link, []]));
  for (const { link } of zones) {
    for (const tap of link.inner) {
      const isWaiting = !tap.judged && tap.conditionalHidden !== true;
      const zone = isWaiting ? zoneAt.get(tap.channel)?.(toUs(tap.seconds)) : undefined;
      linked.get(zone?.link ?? link)!.push(tap);
    }
  }
  for (const [link, inner] of linked) {
    inner.sort((left, right) => left.seconds - right.seconds);
    if (inner.length !== link.inner.length || inner.some((tap, index) => tap !== link.inner[index])) link.inner = inner;
  }
}

/** The inner notes of every judged zone among `scorableNotes`, by time. */
export function collectZoneInnerNotes(scorableNotes: readonly TimedPlayableNote[]): TimedPlayableNote[] {
  let inner: TimedPlayableNote[] | undefined;
  for (const note of scorableNotes) {
    if (note.zone !== undefined && note.zone.inner.length > 0) (inner ??= []).push(...note.zone.inner);
  }
  return inner === undefined ? [] : inner.sort((left, right) => left.seconds - right.seconds);
}

function toUs(seconds: number): number {
  return Math.round(seconds * 1e6);
}

function createZoneNote(column: TimedPlayableNote, link: JudgedZoneLink): TimedPlayableNote {
  return {
    event: column.event,
    // The objects that place a zone are not keysounds.
    soundEvents: [],
    endSoundEvent: undefined,
    chainSounds: undefined,
    channel: column.channel,
    beat: column.beat,
    endBeat: undefined,
    endSeconds: undefined,
    longNoteMode: undefined,
    generatedLongNote: undefined,
    tailRemoved: undefined,
    doubled: undefined,
    visibleUntilBeat: undefined,
    seconds: column.seconds,
    judged: false,
    invisible: undefined,
    zone: link,
  };
}
