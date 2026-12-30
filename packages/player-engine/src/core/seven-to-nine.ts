import { getPlayModeLayouts } from '@be-music/chart-model';
import { removeInPlace } from './array-removal.ts';
import type { PreparedPlaybackChartData } from './bootstrap.ts';
import {
  createInputTokenToChannelsMap,
  createLaneBindings,
  resolveLaneDisplayMode,
  type LaneKeyOverrides,
} from './lane-layout.ts';
import { orderBySeconds } from './note-order.ts';
import { withChartOverrides } from './resolved-chart-overrides.ts';
import { flipDPChannel } from '../lane-random-mode.ts';
import type { TimedPlayableNote, TimedLandmineNote } from '../playable-notes.ts';

export type SevenToNinePattern = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type SevenToNineType = 0 | 1 | 2;
export interface SevenToNineOptions {
  /** The pattern, its scratch type and its threshold; what is left out is as the chart was prepared (`modifiers`). */
  sevenToNinePattern?: SevenToNinePattern;
  sevenToNineType?: SevenToNineType;
  hRandomThresholdBPM?: number;
  /**
   * DP FLIP moved the notes of a DP-TO-SP merge onto the 2P side, out of the conversion's reach. A live play flips them
   * before it converts the chart; a playback, which starts from the unflipped chart, has them flipped here.
   */
  flippedMerge?: boolean;
  /** The player's own lane keys, which the nine lanes take (`LaneModeOptions.laneKeys`). */
  laneKeys?: LaneKeyOverrides;
}

const SOURCE_CHANNELS = ['11', '12', '13', '14', '15', '18', '19', '16'];
// [first key, scratch, spare], in zero-based POPN lane order.
const PATTERNS = [
  [2, 1, 0],
  [1, 0, 8],
  [2, 0, 1],
  [2, 1, 0],
  [0, 7, 8],
  [0, 8, 7],
  [1, 8, 0],
] as const;

/**
 * beatoraja 0.8.9 ModeModifier, after lane randomization. Mutates only the fresh
 * prepared play; source event channels remain the identities recorded by replays.
 * Long-note tails release their reserved destination after that row's mapping.
 */
export function applySevenToNine(chart: PreparedPlaybackChartData, options: SevenToNineOptions = {}): void {
  const pattern = options.sevenToNinePattern ?? chart.modifiers.sevenToNinePattern;
  const type = options.sevenToNineType ?? chart.modifiers.sevenToNineType;
  if (!Number.isInteger(pattern) || pattern < 0 || pattern > 6 || !Number.isInteger(type) || type < 0 || type > 2)
    throw new RangeError('Invalid beatoraja 7-to-9 pattern or scratch type.');
  const bpm = options.hRandomThresholdBPM ?? chart.modifiers.hRandomThresholdBPM;
  if (!Number.isFinite(bpm)) throw new RangeError('Invalid beatoraja 7-to-9 threshold BPM.');
  chart.modifiers = {
    ...chart.modifiers,
    sevenToNinePattern: pattern,
    sevenToNineType: type,
    hRandomThresholdBPM: bpm,
  };
  chart.sevenToNineApplied = pattern > 0 && chart.resolvedChart.playVariant === '7';
  if (!chart.sevenToNineApplied) return;
  if (options.flippedMerge === true)
    for (const notes of [chart.notes, chart.landmineNotes, chart.invisibleNotes])
      for (const note of notes) note.channel = flipDPChannel(note.channel);
  // The upstream seven-key decoder has no slot for #17/FREE ZONE. Do not
  // accidentally turn that ignored source object into a judged ninth-mode key.
  const supported = (note: { channel: string }): boolean => SOURCE_CHANNELS.includes(note.channel);
  const lists = [chart.notes, chart.landmineNotes, chart.invisibleNotes];
  // A list drawn in another order than it is judged in is an array of its own.
  for (const notes of new Set([...lists, chart.renderNotes, chart.renderLandmineNotes, chart.renderInvisibleNotes]))
    removeInPlace<{ channel: string }>(notes, (note) => !supported(note));
  chart.laneSoundNotes = chart.laneSoundNotes.filter(supported);
  if (chart.shadowedNotes) chart.shadowedNotes = chart.shadowedNotes.filter(supported);
  const [keyLane, scLane, restLane] = PATTERNS[pattern]!;
  // The Java source divides a float, then takes ceil, independent of playback speed.
  const threshold = bpm <= 0 ? 0 : Math.ceil(Math.fround(15000 / Math.fround(bpm)));
  const active = Array<number>(9).fill(-1);
  const ends = Array<number>(9).fill(-1);
  const last = Array<number>(9).fill(-100);
  type Note = TimedPlayableNote | TimedLandmineNote;
  type Cell = { note: Note; tail?: boolean; hidden?: boolean; source: number };
  const rows = new Map<number, Cell[]>();
  const add = (beat: number, cell: Cell): void => {
    const row = rows.get(beat) ?? [];
    row.push(cell);
    rows.set(beat, row);
  };
  for (const [notes, hidden] of [
    [chart.notes, false],
    [chart.landmineNotes, false],
    [chart.invisibleNotes, true],
  ] as const) {
    for (const note of notes) {
      const source = SOURCE_CHANNELS.indexOf(note.channel);
      if (source < 0) continue;
      add(note.beat, { note, source, hidden });
      if ('endBeat' in note && note.endBeat !== undefined) add(note.endBeat, { note, source, tail: true });
    }
  }
  for (const [beat, row] of [...rows].sort(([a], [b]) => a - b)) {
    // TimeLine.getTime truncates microseconds to integral milliseconds.
    const now = Math.trunc(chart.resolvedChart.timing.beatToSeconds(beat) * 1000);
    let scratchAtPrimary: boolean;
    if (active[scLane] !== -1 || active[restLane] !== -1) scratchAtPrimary = active[scLane] === 7;
    else if (type === 1) scratchAtPrimary = now - last[scLane]! > threshold || last[scLane]! <= last[restLane]!;
    else if (type === 2) scratchAtPrimary = last[scLane]! <= last[restLane]!;
    else scratchAtPrimary = true;
    for (const cell of row) {
      const destination = cell.source === 7 ? (scratchAtPrimary ? scLane : restLane) : keyLane + cell.source;
      if (!cell.tail) cell.note.channel = `1${destination + 1}`;
      if (cell.hidden) continue;
      if (cell.tail && now === ends[destination]) {
        active[destination] = -1;
        ends[destination] = -1;
      } else {
        if ('endBeat' in cell.note && cell.note.endBeat !== undefined) {
          active[destination] = cell.source;
          if (!cell.tail) ends[destination] = Math.trunc(cell.note.endSeconds! * 1000);
        }
        last[destination] = now;
      }
    }
  }
  chart.defaultChart = withChartOverrides(chart.defaultChart, { playVariant: '9', layouts: getPlayModeLayouts('9') });
  chart.resolvedChart = chart.defaultChart;
  chart.laneBindings = createLaneBindings(['11', '12', '13', '14', '15', '16', '17', '18', '19'], {
    playVariant: '9',
    laneKeys: options.laneKeys,
  });
  chart.inputTokenToChannels = createInputTokenToChannelsMap(chart.laneBindings);
  chart.activeFreeZoneChannels = new Set();
  chart.scorableNotes = [...chart.notes];
  // The judge walks its list by time, which a `#STOP` that takes time back parts from the chart order.
  orderBySeconds(chart.scorableNotes);
  chart.laneDisplayMode = resolveLaneDisplayMode(
    chart.laneBindings.map((lane) => lane.channel),
    { playVariant: '9' },
  );
}
