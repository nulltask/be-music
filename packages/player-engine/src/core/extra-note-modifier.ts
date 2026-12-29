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
  /** The lanes whose long notes and mines the replay does not record: whether a cell of them was open is unsure. */
  unsureLanes?: ReadonlySet<string>;
  /** The recorded notes without a tail. */
  notes: readonly RecordedObject[];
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
  const isUnsure = (lane: string): boolean => options.recorded?.unsureLanes?.has(lane) === true;
  const noteCells = new Set(notes.map(({ beat, channel }) => `${channel}:${beat}`));
  const recordedCells = new Set(options.recorded?.notes.map(({ channel, timeUs }) => `${channel}:${timeUs}`));
  let searches: ExtraNoteSearch[] = [{ lastNote: lanes.map(() => undefined), lastOffset: 0 }];
  for (const [beat, background] of [...rows].sort((a, b) => a[0] - b[0])) {
    while (noteIndex < orderedNotes.length && orderedNotes[noteIndex]!.beat <= beat) {
      const note = orderedNotes[noteIndex++]!;
      if (note.endBeat !== undefined)
        holds.set(note.channel, { untilBeat: note.endBeat, untilUs: toMicroseconds(note.endSeconds ?? -Infinity) });
    }
    const timeUs = toMicroseconds(background[0]!.seconds);
    const isHeld = (lane: string): boolean => {
      const hold = holds.get(lane);
      // The last bit of a hold's end decides one that ends on the row, and in the play it can have come from another
      // option than here: a recorded note on the cell tells that it was open.
      if (options.recorded !== undefined && hold?.untilUs === timeUs) return !recordedCells.has(`${lane}:${timeUs}`);
      return hold !== undefined && hold.untilBeat >= beat;
    };
    const blank = lanes.map((lane) => isIncluded(lane) && !occupied.get(beat)?.has(lane) && !isHeld(lane));
    // An unsure cell without a note is tried both ways, first as it seems here. The ways that give the recorded notes on
    // the other lanes go on.
    let ways = [blank];
    for (const [key, lane] of lanes.entries()) {
      if (!isUnsure(lane) || !isIncluded(lane) || noteCells.has(`${lane}:${beat}`)) continue;
      ways = [...ways, ...ways.map((cells) => cells.map((open, index) => (index === key ? !open : open)))];
    }
    let next = searches.flatMap((search) => ways.map((cells) => convertRow(search, background, cells, depth, beat)));
    if (next.length > 1) {
      const matching = next.filter(({ row }) =>
        lanes.every(
          (lane, key) =>
            !blank[key] || isUnsure(lane) || recordedCells.has(`${lane}:${timeUs}`) === row!.placed.has(key),
        ),
      );
      // Searches in the same state go on alike: the first stands for all of them.
      const byState = new Map<string, ExtraNoteSearch>();
      for (const search of matching.length > 0 ? matching : next) {
        const state = JSON.stringify([search.lastOffset, search.lastNote]);
        if (!byState.has(state)) byState.set(state, search);
      }
      next = [...byState.values()].slice(0, MAX_SEARCHES);
    }
    searches = next;
  }
  const removed = new Set<TimedSampleTrigger>();
  const added: { trigger: TimedSampleTrigger; note: ResolvedNote }[] = [];
  for (let row = searches[0]!.row; row !== undefined; row = row.previous) {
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

/** How many ways of the conversion go on at once. A dense chart has a few thousand at the very most. */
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
