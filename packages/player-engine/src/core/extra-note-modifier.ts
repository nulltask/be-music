import {
  PLAY_MODE_LAYOUTS,
  type ResolvedChart,
  type ResolvedNote,
  type TimedSampleTrigger,
} from '@be-music/chart-model';
import { toTimedPlayableNote, type TimedLandmineNote, type TimedPlayableNote } from '../playable-notes.ts';
import { resolveModifierLanes } from './chart-modifier-timelines.ts';
import { withChartOverrides } from './resolved-chart-overrides.ts';

/** beatoraja 0.8.9 PlayerConfig: default 0 (disabled), integer range 0..100. */
export function clampExtraNoteDepth(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(100, Math.trunc(value))) : 0;
}

/** Where a recorded play has an object: its lane before the lane options, and its time. */
export interface RecordedObject {
  channel: string;
  timeUs: number;
}

const toMicroseconds = (seconds: number): number => Math.round(seconds * 1e6);

/** What a recorded play tells about the cells that were open in it. */
export interface RecordedExtraNotes {
  /** The lanes whose notes and mines the replay does not record. */
  unrecordedLanes?: ReadonlySet<string>;
  /** Whether a random option filled cells of the unrecorded lanes, so which of them were open is unsure. */
  unsure?: boolean;
  /** The recorded notes without a tail. */
  notes: readonly RecordedObject[];
  /**
   * The lanes that a conversion after this one gave a note at `timeUs`, which the recorded notes hold too, when this one
   * put its notes on the `placed` lanes there.
   */
  resolveCopies?: (timeUs: number, placed: readonly string[]) => ReadonlySet<string>;
}

/**
 * ExtraNoteModifier at 83574048, after LN/mine modification and before lane shuffling.
 * The source computes blank cells once per row: later depth iterations can overwrite a
 * converted note while removing its background sound. Preserve that behavior, including
 * the keyCount-1 WAV search and retaining the search offset rather than the chosen lane.
 * Source noteType is unused; every conversion remains a normal note.
 */
export function addExtraNotes(
  source: ResolvedChart,
  notes: TimedPlayableNote[],
  mines: readonly TimedLandmineNote[],
  options: { depth?: number; scratch?: boolean; laneModeExtension?: string; recorded?: RecordedExtraNotes } = {},
): { chart: ResolvedChart; changes: number } {
  const depth = clampExtraNoteDepth(options.depth ?? 0);
  if (depth === 0) return { chart: source, changes: 0 };
  const lanes = resolveModifierLanes(source, options.laneModeExtension);
  const scratch = new Set(
    (source.playVariant === '9' ? [] : PLAY_MODE_LAYOUTS[source.playVariant].lanes)
      .filter((lane) => lane.kind !== 'key')
      .map((lane) => lane.channel),
  );
  const isIncluded = (lane: string): boolean => options.scratch === true || !scratch.has(lane);
  const rows = new Map<number, TimedSampleTrigger[]>();
  for (const trigger of source.sampleTriggers) {
    if (trigger.channel !== '01') continue;
    const row = rows.get(trigger.beat) ?? [];
    row.push(trigger);
    rows.set(trigger.beat, row);
  }
  const orderedNotes = [...notes].sort((a, b) => a.beat - b.beat);
  const occupied = new Map<number, Set<string>>();
  for (const note of [...notes, ...mines]) {
    const row = occupied.get(note.beat) ?? new Set<string>();
    row.add(note.channel);
    occupied.set(note.beat, row);
  }
  const holds = new Map<string, { untilBeat: number; untilUs: number }>();
  let noteIndex = 0;
  const isUnrecorded = (lane: string): boolean => options.recorded?.unrecordedLanes?.has(lane) === true;
  const noteCells = new Set(notes.map(({ beat, channel }) => `${channel}:${beat}`));
  const recordedCells = new Set(options.recorded?.notes.map(({ channel, timeUs }) => `${channel}:${timeUs}`));
  const knownCells = new Set(notes.map(({ seconds, channel }) => `${channel}:${toMicroseconds(seconds)}`));
  const orderedRows = [...rows].sort((a, b) => a[0] - b[0]);
  // A very fast tempo puts several rows in one microsecond: the recorded notes there do not tell which row they are of.
  const rowTimes = orderedRows.map(([, row]) => toMicroseconds(row[0]!.seconds));
  const sharedTimes = new Set(rowTimes.filter((timeUs, index) => timeUs === rowTimes[index - 1]));
  const lastRowOf = new Map(
    orderedRows.flatMap(([beat, row]) => row.map(({ sampleKey }) => [sampleKey, beat] as const)),
  );
  let searches: ExtraNoteSearch[] = [{ lastNote: lanes.map(() => undefined), lastOffset: 0 }];
  for (const [beat, background] of orderedRows) {
    while (noteIndex < orderedNotes.length && orderedNotes[noteIndex]!.beat <= beat) {
      const note = orderedNotes[noteIndex++]!;
      if (note.endBeat !== undefined)
        holds.set(note.channel, { untilBeat: note.endBeat, untilUs: toMicroseconds(note.endSeconds ?? -Infinity) });
    }
    const timeUs = toMicroseconds(background[0]!.seconds);
    const isRecorded = (lane: string): boolean => recordedCells.has(`${lane}:${timeUs}`);
    const recordTells = options.recorded !== undefined && !sharedTimes.has(timeUs);
    const isHeld = (lane: string): boolean => {
      const hold = holds.get(lane);
      if (hold === undefined) return false;
      // The last bit of a hold's end decides one that ends on the row, and in the play it can have come from another
      // option than here: a recorded note on the cell tells that it was open.
      if (recordTells && !isUnrecorded(lane) && hold.untilUs === timeUs && Math.abs(hold.untilBeat - beat) < 1e-6)
        return !isRecorded(lane);
      return hold.untilBeat >= beat;
    };
    // A mine that nanasigroove's ADDMINE put less than a microsecond off the row left the cell open, and here it is on the
    // row: the recorded note that is not one of `notes` tells, unless it can be a copy, which a mine does not keep off.
    const isBesideMine = (lane: string): boolean =>
      recordTells &&
      isIncluded(lane) &&
      occupied.get(beat)?.has(lane) === true &&
      isRecorded(lane) &&
      !knownCells.has(`${lane}:${timeUs}`);
    const resolveCopies = options.recorded?.resolveCopies;
    const blank = lanes.map(
      (lane) =>
        isIncluded(lane) &&
        (!occupied.get(beat)?.has(lane) || (resolveCopies === undefined && isBesideMine(lane))) &&
        !isHeld(lane),
    );
    // An unsure cell is tried both ways, first as it seems here. The ways that give the recorded notes go on.
    const isEither = (lane: string): boolean =>
      isUnrecorded(lane)
        ? options.recorded?.unsure === true && isIncluded(lane) && !noteCells.has(`${lane}:${beat}`)
        : resolveCopies !== undefined && isBesideMine(lane);
    let ways = [blank];
    for (const [key, lane] of lanes.entries()) {
      if (!isEither(lane)) continue;
      ways = [...ways, ...ways.map((cells) => cells.map((open, index) => (index === key ? !open : open)))];
    }
    let next = searches.flatMap((search) => ways.map((cells) => convertRow(search, background, cells, depth, beat)));
    if (next.length > 1) {
      const told = [...lanes.entries()].filter(([key, lane]) => !isUnrecorded(lane) && (blank[key] || isEither(lane)));
      const givesRecorded = (placed: ConvertedRow['placed']): boolean => {
        const copies = resolveCopies?.(
          timeUs,
          [...placed.keys()].map((key) => lanes[key]!),
        );
        return told.every(([key, lane]) => isRecorded(lane) === (placed.has(key) || copies?.has(lane) === true));
      };
      const matching = told.length === 0 ? next : next.filter(({ row }) => givesRecorded(row!.placed));
      // Searches in the same state go on alike: the first stands for all of them. A sound no later row has is as good as
      // none.
      const isOver = (sound: string | undefined): boolean => sound === undefined || lastRowOf.get(sound)! <= beat;
      const byState = new Map<string, ExtraNoteSearch>();
      for (const search of matching.length > 0 ? matching : next) {
        let state = String(search.lastOffset);
        for (const sound of search.lastNote) state += isOver(sound) ? '\n' : `\n${sound}`;
        if (!byState.has(state)) byState.set(state, search);
      }
      next = [...byState.values()].slice(0, MAX_SEARCHES);
    }
    searches = next;
  }
  const removed = new Set<TimedSampleTrigger>();
  const added: { trigger: TimedSampleTrigger; note: ResolvedNote }[] = [];
  const convertedRows: ConvertedRow[] = [];
  for (let row = searches[0]!.row; row !== undefined; row = row.previous) convertedRows.push(row);
  // In time order: notes of one lane at the same time keep the order of their rows.
  for (const row of convertedRows.reverse()) {
    for (const trigger of row.removed) removed.add(trigger);
    for (const [key, trigger] of row.placed) {
      const channel = lanes[key]!;
      added.push({
        trigger,
        note: {
          kind: 'tap',
          channel,
          beat: row.beat,
          seconds: trigger.seconds,
          sampleKey: trigger.sampleKey,
          event: { ...trigger.event, channel },
        },
      });
    }
  }
  if (removed.size === 0) return { chart: source, changes: 0 };
  for (const { note } of added) notes.push(toTimedPlayableNote(note));
  notes.sort((a, b) => a.seconds - b.seconds || a.channel.localeCompare(b.channel));
  const converted = new Map(
    added.map(({ trigger, note }) => [trigger, { ...trigger, event: note.event, channel: note.channel }]),
  );
  const sampleTriggers = source.sampleTriggers.flatMap((trigger) => {
    const replacement = converted.get(trigger);
    return replacement ? [replacement] : removed.has(trigger) ? [] : [trigger];
  });
  const resolvedNotes = [...source.notes, ...added.map(({ note }) => note)].sort(
    (a, b) => a.beat - b.beat || a.channel.localeCompare(b.channel),
  );
  return {
    chart: withChartOverrides(source, {
      notes: resolvedNotes,
      sampleTriggers,
      lastNoteSeconds: added.reduce((last, { note }) => Math.max(last, note.seconds), source.lastNoteSeconds),
    }),
    changes: removed.size,
  };
}

/**
 * How many ways of the conversion go on at once, which bounds the time a chart can take. Charts with open keys have a few.
 * One whose rows have every key full for hundreds of rows on end tells nothing meanwhile, and the ways go up with its
 * sounds: past this many, the play's own way can be lost, and its replay then does not open.
 */
const MAX_SEARCHES = 4096;

/** The conversion up to a row: what its sound search reads, and the rows it converted, the last first. */
interface ExtraNoteSearch {
  /** The sound each lane last got. */
  readonly lastNote: readonly (string | undefined)[];
  readonly lastOffset: number;
  readonly row?: ConvertedRow;
}

interface ConvertedRow {
  readonly beat: number;
  /** The note each lane (by index) ends up with; a later one of the row takes the place of an earlier one. */
  readonly placed: ReadonlyMap<number, TimedSampleTrigger>;
  /** Every background sound that became a note, replaced ones included. */
  readonly removed: readonly TimedSampleTrigger[];
  readonly previous?: ConvertedRow;
}

/** Converts up to `depth` of a row's background sounds into notes on its `blank` lanes. */
function convertRow(
  search: ExtraNoteSearch,
  background: readonly TimedSampleTrigger[],
  blank: readonly boolean[],
  depth: number,
  beat: number,
): ExtraNoteSearch {
  const lastNote = [...search.lastNote];
  let { lastOffset } = search;
  const placed = new Map<number, TimedSampleTrigger>();
  const removed: TimedSampleTrigger[] = [];
  for (let d = 0; d < depth && removed.length < background.length; d++) {
    const trigger = background[removed.length]!;
    let offset = lastOffset;
    for (let j = 1; j < blank.length; j++, offset = (offset + 1) % blank.length)
      if (lastNote[offset] === trigger.sampleKey) break;
    lastOffset = offset;
    for (let j = 0; j < blank.length; j++) {
      const key = (offset + j) % blank.length;
      if (!blank[key]) continue;
      lastNote[key] = trigger.sampleKey;
      removed.push(trigger);
      placed.set(key, trigger);
      break;
    }
  }
  return { lastNote, lastOffset, row: { beat, placed, removed, previous: search.row } };
}
